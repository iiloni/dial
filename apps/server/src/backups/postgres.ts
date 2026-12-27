import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import type postgres from 'postgres';
import { z } from 'zod';
import { connect as openConnection } from '../db/connect';
import type { DatabaseInfo } from './archive';
import { BackupError, CommandError, RolledBackError } from './errors';
import { ANSWER_TIMEOUT_MS, LOCK_TIMEOUT_MS } from './lockTimeout';

/**
 * How soon Postgres lets go of a connection whose other end is gone. A container that is killed
 * may not close its own, and Postgres would keep a restore's locks on every table for two hours,
 * with nobody able to use Dial. Shorter in all than the wait for a lock. Keepalives are for a
 * connection that is quiet. One with an answer still under way, as while the rows load, sends
 * none, and would be tried for a quarter of an hour without the last of these, in milliseconds.
 */
const LOST_CLIENT = {
  tcp_keepalives_idle: 20,
  tcp_keepalives_interval: 10,
  tcp_keepalives_count: 3,
  tcp_user_timeout: 50_000,
};

const settings = (values: Record<string, number>, set = 'SET') =>
  Object.entries(values)
    .map(([name, value]) => `${set} ${name} = ${value};\n`)
    .join('');

/**
 * Also finds out whether Postgres is there. A proxy that takes connections and closes them, as it has
 * none to pass them on to, would be tried again without end. This gives the connection up instead.
 */
async function applySettings(sql: postgres.Sql) {
  const unanswered = setTimeout(() => void sql.end({ timeout: 0 }), ANSWER_TIMEOUT_MS);
  try {
    await sql.unsafe(settings({ lock_timeout: LOCK_TIMEOUT_MS, ...LOST_CLIENT }));
  } finally {
    clearTimeout(unanswered);
  }
}

// Each step opens its own connection instead of the server's pool: the CLI runs these with
// no server, and a restore points one at a scratch database. It stays open until it is ended:
// a restore's own says that its scratch database is in use (`dropLeftScratch`). The settings
// follow in a statement: a pooler such as PgBouncer refuses a connection that starts with them.
// One that was cut off starts anew without them, so they are applied again after a long pause.
async function connect(url: string, name = 'dial-backup') {
  const target = new URL(url);
  // One in the URL would win over the name given here.
  target.searchParams.delete('application_name');
  const sql = openConnection(target.href, {
    max: 1,
    max_lifetime: null,
    onnotice: () => {},
    connection: { application_name: name },
  });
  try {
    await applySettings(sql);
  } catch (error) {
    await close(sql);
    throw error;
  }
  return sql;
}

/**
 * Ends a connection within seconds. One that was cut off while it waited for an answer, and cannot
 * connect again, would otherwise never say that it ended, and the restore would never be over.
 */
const close = (sql: postgres.Sql) => sql.end({ timeout: 5 });

/** The connection as libpq's environment, which keeps the password out of process arguments. */
function connectionEnv(url: string): NodeJS.ProcessEnv {
  const parsed = new URL(url);
  const sslmode = parsed.searchParams.get('sslmode');
  return {
    ...process.env,
    PGHOST: parsed.hostname,
    PGPORT: parsed.port || '5432',
    PGUSER: decodeURIComponent(parsed.username),
    PGPASSWORD: decodeURIComponent(parsed.password),
    PGDATABASE: decodeURIComponent(parsed.pathname.slice(1)),
    ...(sslmode ? { PGSSLMODE: sslmode } : {}),
  };
}

function withDatabase(url: string, name: string, login?: { user: string; password: string }) {
  const parsed = new URL(url);
  parsed.pathname = `/${name}`;
  if (login) {
    parsed.username = login.user;
    parsed.password = login.password;
  }
  return parsed.toString();
}

/**
 * Tables whose data stays out of archives, and out of what a restore loads from an archive
 * that has it: a backup is a file that gets copied around, and a session is a way in. The
 * tables themselves are kept, so a restore signs everyone out. Every other table is backed up
 * without being named here, so a new one needs no change.
 */
export const CREDENTIAL_TABLES = ['session'] as const;

const WITHOUT_CREDENTIALS = CREDENTIAL_TABLES.map(
  (table) => `--exclude-table-data=public.${table}`,
);

const UNSAFE_ROLE =
  'The database user can make roles or reach the database host’s files or programs, which a backup could misuse. Restore with a superuser, or with a user that has none of those powers.';

function run(
  command: string,
  args: string[],
  url: string,
  {
    name,
    onOutput,
    input,
  }: { name?: string; onOutput?: (chunk: Buffer) => void; input?: Readable } = {},
) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, {
      env: { ...connectionEnv(url), ...(name ? { PGAPPNAME: name } : {}) },
      stdio: [input ? 'pipe' : 'ignore', onOutput ? 'pipe' : 'ignore', 'pipe'],
    });
    // The command says itself what is wrong when it gets less than it needs, or stops reading.
    if (input) pipeline(input, child.stdin!).catch(() => {});
    if (onOutput) child.stdout?.on('data', onOutput);
    let stderr = '';
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr = (stderr + chunk.toString()).slice(-2000);
    });
    child.on('error', (error: NodeJS.ErrnoException) =>
      reject(
        new BackupError(
          error.code === 'ENOENT'
            ? `${command} is not installed. Backups need the PostgreSQL client tools.`
            : `${command} could not run: ${error.message}`,
        ),
      ),
    );
    child.on('close', (code) =>
      code === 0
        ? resolve()
        : reject(
            new CommandError(`${command} failed: ${stderr.trim() || `exit code ${code}`}`, code),
          ),
    );
  });
}

/** Whether the database has been migrated at all. A new server's has not. */
export async function hasDialData(url: string) {
  const sql = await connect(url);
  try {
    const [row] = await sql<{ found: boolean }[]>`
      SELECT to_regclass('drizzle.__drizzle_migrations') IS NOT NULL AS found`;
    return row?.found === true;
  } finally {
    await close(sql);
  }
}

/** What a backup's manifest says about the database, read when the backup starts. */
export async function databaseInfo(url: string): Promise<DatabaseInfo> {
  if (!(await hasDialData(url))) throw new BackupError('This server has no data to back up yet.');
  const sql = await connect(url);
  try {
    const [version] = await sql<{ version: string }[]>`
      SELECT current_setting('server_version') AS version`;
    const [migrations] = await sql<{ count: number; latest: string | null }[]>`
      SELECT count(*)::int AS count, max(created_at)::text AS latest
      FROM drizzle.__drizzle_migrations`;
    // Counted for the admin's benefit only, and before this build's migrations have run: a
    // table an older version did not have counts as empty rather than failing the backup.
    const count = async (table: string, where = sql`TRUE`) => {
      const [found] = await sql<{ found: boolean }[]>`
        SELECT to_regclass(${`public.${table}`}) IS NOT NULL AS found`;
      if (!found?.found) return 0;
      const [row] = await sql<{ total: number }[]>`
        SELECT count(*)::int AS total FROM ${sql(table)} WHERE ${where}`;
      return row?.total ?? 0;
    };
    return {
      postgres: version?.version ?? 'unknown',
      migrations: migrations?.count ?? 0,
      latestMigration: migrations?.latest ? Number(migrations.latest) : null,
      users: await count('user'),
      brews: await count('brew_logs', sql`deleted_at IS NULL`),
      size: await databaseSize(url),
    };
  } finally {
    await close(sql);
  }
}

/** The database's size on disk in bytes, indexes included. */
export async function databaseSize(url: string) {
  const sql = await connect(url);
  try {
    const [row] = await sql<{ size: string }[]>`
      SELECT pg_database_size(current_database())::text AS size`;
    return Number(row?.size ?? 0);
  } finally {
    await close(sql);
  }
}

const journalSchema = z.object({ entries: z.array(z.object({ when: z.number().int() })) });

/** When this build's newest migration was generated. A backup past it came from a newer Dial. */
export async function latestKnownMigration(migrationsFolder: string) {
  const journal = journalSchema.parse(
    JSON.parse(await readFile(join(migrationsFolder, 'meta', '_journal.json'), 'utf8')),
  );
  return Math.max(0, ...journal.entries.map((entry) => entry.when));
}

/** Dumps the whole database in pg_dump's custom format, which is compressed. */
export async function dumpDatabase(url: string, file: string) {
  await run(
    'pg_dump',
    [
      '--format=custom',
      '--no-owner',
      '--no-privileges',
      // Electric's publication belongs to the running server, not to the data.
      '--no-publications',
      '--no-subscriptions',
      // Something that holds a table for good must fail the backup, not hang it.
      `--lock-wait-timeout=${LOCK_TIMEOUT_MS}`,
      ...WITHOUT_CREDENTIALS,
      '--file',
      file,
    ],
    url,
  );
  // Reading the dump's table of contents catches one that pg_dump left unfinished.
  await run('pg_restore', ['--list', '--file', '/dev/null', file], url);
  if ((await stat(file)).size === 0) throw new BackupError('pg_dump wrote an empty dump.');
}

/**
 * The size of a dump's rows as text, which is counted and not written anywhere. The dump is
 * compressed, and so is long text in the database: either can hold far more than its own size.
 */
export async function rowsAsText(url: string, dump: Readable) {
  let bytes = 0;
  await run('pg_restore', ['--data-only', '--file', '-'], url, {
    input: dump,
    onOutput: (chunk) => {
      bytes += chunk.byteLength;
    },
  });
  return bytes;
}

async function publicTables(sql: postgres.Sql) {
  const rows = await sql<{ name: string }[]>`
    SELECT format('%I.%I', schemaname, tablename) AS name
    FROM pg_tables WHERE schemaname = 'public' ORDER BY 1`;
  return rows.map((row) => row.name);
}

const SCRATCH = /^dial_restore_[0-9a-f]{12}$/;

/**
 * Drops the scratch databases, and their roles, of restores that were killed before they could:
 * each is a whole copy of somebody's data. A restore under way holds a connection by the name of
 * its own, which other servers on the same Postgres are seen by too. All that work in the scratch
 * database have that name as well, so that losing one does not make it look left behind.
 */
export async function dropLeftScratch(url: string) {
  const sql = await connect(url);
  try {
    const left = await sql<{ name: string; database: boolean }[]>`
      SELECT name, database FROM (
        SELECT datname AS name, true AS database FROM pg_database
        WHERE pg_has_role(current_user, datdba, 'MEMBER')
        UNION ALL
        SELECT rolname, false FROM pg_roles
        WHERE (SELECT rolsuper FROM pg_roles WHERE rolname = current_user)
      ) AS found
      WHERE name LIKE 'dial_restore_%'
        AND name NOT IN (SELECT application_name FROM pg_stat_activity WHERE application_name IS NOT NULL)
      ORDER BY database DESC`;
    for (const { name, database } of left) {
      if (!SCRATCH.test(name)) continue;
      await sql.unsafe(
        database
          ? `DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`
          : `DROP ROLE IF EXISTS "${name}"`,
      );
    }
  } finally {
    await close(sql);
  }
}

/** A restore that left nobody in charge could not be undone from the app. */
async function requireAdminAccount(scratch: postgres.Sql) {
  const [admin] = await scratch`SELECT 1 FROM public."user" WHERE role = 'admin' LIMIT 1`;
  if (!admin) {
    throw new BackupError('This backup has no admin account, so nobody could manage the server.');
  }
}

/**
 * Replaces the database's rows with a dump's, in three steps:
 *
 * 1. Load the dump into a scratch database and migrate it to this build's schema. A damaged
 *    dump or a failing migration stops here, with the live database untouched.
 *    A dump is SQL, and an uploaded one is whatever its author wrote. The server's own role
 *    is usually the cluster's superuser, which could run programs on the database host, so
 *    the dump is loaded, migrated and read back by a role made for this one restore that
 *    owns the scratch database and nothing else.
 * 2. Copy the scratch database's rows out.
 * 3. In one transaction, truncate the live tables and load those rows. The rows go in as they
 *    are: no route runs, so nothing moves a weight or logs caffeine again.
 *
 * The live tables are emptied and refilled rather than dropped and recreated because Electric
 * follows tables by identity. A truncate reaches it through replication and invalidates
 * every shape, so each device re-syncs; a dropped table would leave it serving stale logs.
 */
export async function restoreDatabase(
  url: string,
  dumpFile: string,
  {
    workDir,
    migrationsFolder,
    migrated,
    beforeReplace,
  }: {
    workDir: string;
    migrationsFolder: string;
    /** Whether the live database has this build's schema already. */
    migrated: boolean;
    /** Runs once the dump has proved good, just before the live rows are replaced. */
    beforeReplace?: () => Promise<unknown>;
  },
) {
  const scratchName = `dial_restore_${randomBytes(6).toString('hex')}`;
  const live = await connect(url, scratchName);
  let scratchUrl = withDatabase(url, scratchName);
  let sandboxed = false;
  try {
    try {
      const [role] = await live<{ superuser: boolean; powerful: boolean }[]>`
        SELECT rolsuper AS superuser,
          rolcreaterole
            OR pg_has_role(current_user, 'pg_execute_server_program', 'MEMBER')
            OR pg_has_role(current_user, 'pg_write_server_files', 'MEMBER')
            OR pg_has_role(current_user, 'pg_read_server_files', 'MEMBER') AS powerful
        FROM pg_roles WHERE rolname = current_user`;
      // A plain role has no such powers to keep from the dump, and cannot make another. One
      // that reaches the host's files or programs without being a superuser cannot hand
      // the dump to a lesser role either, so it does not restore at all.
      if (role && !role.superuser && role.powerful) throw new BackupError(UNSAFE_ROLE);
      if (role?.superuser) {
        const password = randomBytes(24).toString('hex');
        await live.unsafe(`CREATE ROLE "${scratchName}" LOGIN PASSWORD '${password}'`);
        sandboxed = true;
        scratchUrl = withDatabase(url, scratchName, { user: scratchName, password });
      }
      await live.unsafe(
        `CREATE DATABASE "${scratchName}"${sandboxed ? ` OWNER "${scratchName}"` : ''}`,
      );
      // For pg_restore and pg_dump, which set none of these. One that is cut off says that the
      // scratch database is in use, and must not say so for hours.
      await live.unsafe(settings(LOST_CLIENT, `ALTER DATABASE "${scratchName}" SET`));
    } catch (error) {
      if (error instanceof BackupError) throw error;
      throw new BackupError(
        `Restoring needs a scratch database, which the database user could not create: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
    // Without a superuser to make a sandbox role, the dump is loaded as the live database's
    // owner, and SQL written to do harm could reach that database. docs/backups.md says so.
    await run(
      'pg_restore',
      [
        '--no-owner',
        '--no-privileges',
        '--exit-on-error',
        '--single-transaction',
        '--dbname',
        scratchName,
        dumpFile,
      ],
      scratchUrl,
      { name: scratchName },
    );

    const scratch = await connect(scratchUrl, scratchName);
    let restored: string[];
    try {
      await migrate(drizzle(scratch), { migrationsFolder });
      restored = await publicTables(scratch);
      await requireAdminAccount(scratch);
    } finally {
      await close(scratch);
    }

    const dataFile = join(workDir, 'data.sql');
    await run(
      'pg_dump',
      [
        '--data-only',
        '--schema=public',
        '--no-owner',
        '--no-privileges',
        ...WITHOUT_CREDENTIALS,
        '--file',
        dataFile,
      ],
      scratchUrl,
      { name: scratchName },
    );

    // It had nothing to do while the dump loaded, and may have been cut off meanwhile.
    await applySettings(live);
    const matchingTables = async () => {
      const tables = await publicTables(live);
      if (tables.join() !== restored.join()) {
        throw new BackupError('The backup’s tables do not match this version of Dial.');
      }
      return tables;
    };
    if (migrated) await matchingTables();
    await beforeReplace?.();
    await applySettings(live);
    // A running server's database is migrated already. A new server's (the CLI on a fresh host)
    // has no tables to restore into yet, and one that is behind is backed up as it is first.
    await migrate(drizzle(live), { migrationsFolder });
    const tables = await matchingTables();
    const clearFile = join(workDir, 'clear.sql');
    // A forgotten session that holds a table must fail the restore, not hang the server.
    await writeFile(
      clearFile,
      `${settings({ lock_timeout: LOCK_TIMEOUT_MS, ...LOST_CLIENT }, 'SET LOCAL')}TRUNCATE TABLE ${tables.join(', ')} CASCADE;\n`,
    );
    await run(
      'psql',
      [
        '--no-psqlrc',
        '--quiet',
        '--single-transaction',
        '--set',
        'ON_ERROR_STOP=1',
        '--file',
        clearFile,
        '--file',
        dataFile,
      ],
      url,
    ).catch((error: unknown) => {
      // psql's code for giving up on a script, whose one transaction then never commits. After a
      // lost connection, which has another code, nobody knows.
      throw error instanceof CommandError && error.code === 3
        ? new RolledBackError(error.message)
        : error;
    });
  } finally {
    // Each only after an answer: behind a proxy that has no Postgres, a statement could wait for good.
    // The first try for one may only find out that the connection was cut off before.
    const drop = (what: string, how = '') =>
      applySettings(live)
        .catch(() => applySettings(live))
        .then(() => live.unsafe(`DROP ${what} IF EXISTS "${scratchName}"${how}`))
        .catch((error: unknown) =>
          console.error(`Could not drop ${what.toLowerCase()} ${scratchName}`, error),
        );
    await drop('DATABASE', ' WITH (FORCE)');
    if (sandboxed) await drop('ROLE');
    await close(live);
  }
}
