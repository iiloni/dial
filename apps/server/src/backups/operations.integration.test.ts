import { execFile, spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import {
  cp,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  statfs,
  utimes,
  writeFile,
} from 'node:fs/promises';
import { type AddressInfo, createConnection, createServer, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Db } from '../db/client';
import { migrationsFolder } from '../db/migrations';
import * as schema from '../db/schema';
import {
  startTestServer,
  type TestAccount,
  type TestServer,
  TURN_TIMEOUT,
  takeRestoreTurn,
  testPostgres,
} from '../testing/server';
import { DATABASE, extractFile, openArchive, writeArchive } from './archive';
import { backUpBeforeUpdate, finishUpdate } from './beforeUpdate';
import { createBackup, restoreBackup } from './operations';
import { databaseInfo, dropLeftScratch, dumpDatabase, restoreDatabase } from './postgres';
import { type BackupConfig, listBackups, readUpdateState, writeUpdateState } from './store';

// Long enough for the tests that let go of a table once something waits for it.
vi.mock('./lockTimeout', () => ({ LOCK_TIMEOUT_MS: 5000, ANSWER_TIMEOUT_MS: 5000 }));
vi.mock('node:fs/promises', async (actual) => {
  const fs = await actual<typeof import('node:fs/promises')>();
  return { ...fs, statfs: vi.fn(fs.statfs) };
});

const available = Boolean(testPostgres) && spawnSync('pg_dump', ['--version']).status === 0;
const connect = (url: string) => postgres(url, { max: 1, onnotice: () => {} });
const MB = 1024 * 1024;
/** Each look drops databases, which takes a busy disk seconds, and some only go at a later look. */
const CLEARING = { timeout: 20_000, interval: 100 };

/** Backs up and restores real databases with the real pg_dump, pg_restore and psql. */
describe.skipIf(!available)('backing up and restoring a Dial server', { timeout: 120_000 }, () => {
  const suffix = randomBytes(6).toString('hex');
  const databases: string[] = [];
  const roles: string[] = [];
  let endTurn: (() => Promise<void>) | undefined;
  let server: TestServer;
  let sql: TestServer['sql'];
  let addDemoCellar: typeof import('../db/demo').addDemoCellar;
  let admin: postgres.Sql;
  let ada: TestAccount;
  let bob: TestAccount;
  let dir: string;
  let config: BackupConfig;
  /** A backup of the demo data, and every row it was made from. */
  let backup: string;
  let original: Record<string, string[]>;

  const pathOf = (name: string) => join(config.backupsDir, name);
  const kinds = async (kind: string) =>
    (await listBackups(config)).filter((item) => item.kind === kind).map(({ name }) => name);

  /** An empty database, dropped at the end. */
  async function database(name: string, owner?: { role: string; password: string }) {
    const full = `dial_backup_${name}_${suffix}`;
    await admin.unsafe(`CREATE DATABASE "${full}"${owner ? ` OWNER "${owner.role}"` : ''}`);
    databases.push(full);
    const url = new URL(testPostgres!);
    url.pathname = `/${full}`;
    if (owner) {
      url.username = owner.role;
      url.password = owner.password;
    }
    return url.toString();
  }

  /**
   * Every row of every table in the database, the session table aside, as text so that instants,
   * decimals and JSON compare exactly. Read from the database, so a table added later counts too.
   */
  async function everything(db: postgres.Sql = sql) {
    const tables = await db<{ name: string }[]>`
      SELECT tablename AS name FROM pg_tables
      WHERE schemaname = 'public' AND tablename <> 'session' ORDER BY 1`;
    const rows: Record<string, string[]> = {};
    for (const { name } of tables) {
      const found = await db.unsafe(
        `SELECT row_to_json(t)::text AS row FROM public."${name}" t ORDER BY 1`,
      );
      rows[name] = found.map(({ row }) => row as string);
    }
    return rows;
  }
  const everythingAt = async (url: string) => {
    const db = connect(url);
    try {
      return await everything(db);
    } finally {
      await db.end();
    }
  };
  const count = async (table: string, db: postgres.Sql = sql) =>
    (await db.unsafe(`SELECT count(*)::int AS n FROM public."${table}"`))[0]!.n as number;

  /** The roles and databases a restore works in, which none may leave behind. */
  const scratch = async () =>
    (
      await admin`
        SELECT rolname AS name FROM pg_roles WHERE rolname LIKE 'dial_restore_%'
        UNION ALL SELECT datname FROM pg_database WHERE datname LIKE 'dial_restore_%'`
    ).map((row) => row.name as string);

  /** A session that keeps what it read or locked until it is ended. */
  async function hold(statement: string) {
    const held = connect(config.databaseUrl);
    await held.unsafe('BEGIN');
    await held.unsafe(statement);
    return held;
  }
  /** The sessions on the server's database that wait for a lock, as a restore does behind `hold`. */
  const waiting = async () =>
    (
      await admin`
        SELECT pid FROM pg_stat_activity
        WHERE datname = ${new URL(config.databaseUrl).pathname.slice(1)}
          AND wait_event_type = 'Lock'`
    ).map(({ pid }) => pid as number);
  const untilWaiting = () =>
    expect.poll(waiting, { timeout: 60_000, interval: 100 }).toHaveLength(1);
  /** What operations are working in, or left. */
  const work = () => readdir(join(config.backupsDir, '.tmp'));

  /** A server from before all but the first migration, with an admin. */
  async function olderServer(name: string): Promise<BackupConfig> {
    const older = join(dir, `first-migrations-${name}`);
    await cp(migrationsFolder, older, { recursive: true });
    const journal = JSON.parse(await readFile(join(older, 'meta', '_journal.json'), 'utf8'));
    expect(journal.entries.length).toBeGreaterThan(1);
    journal.entries = journal.entries.slice(0, 1);
    await writeFile(join(older, 'meta', '_journal.json'), JSON.stringify(journal));
    const then = { ...config, databaseUrl: await database(name), migrationsFolder: older };
    const old = connect(then.databaseUrl);
    try {
      await migrate(drizzle(old), { migrationsFolder: older });
      await old`INSERT INTO "user" (id, name, email, role) VALUES ('old', 'Old', 'o@x.org', 'admin')`;
    } finally {
      await old.end();
    }
    return then;
  }

  const demo = (db: Db, account: Pick<TestAccount, 'id' | 'barId'>, zone: string) =>
    db.transaction((tx) =>
      addDemoCellar(tx, { barId: account.barId, userId: account.id, zone, now: new Date() }),
    );

  /** An archive with a dump of the test's own, whose checksums are all right. */
  async function archiveOf(name: string, dumpFile: string, latestMigration = 1) {
    const path = join(dir, `${name}.zip`);
    await writeArchive(path, {
      kind: 'manual',
      createdAt: new Date(),
      appVersion: null,
      dumpFile,
      database: { postgres: '17', migrations: 1, latestMigration, users: 1, brews: 0, size: 0 },
    });
    return path;
  }

  beforeAll(async () => {
    endTurn = await takeRestoreTurn();
    server = await startTestServer('backups');
    ({ sql } = server);
    // It opens the server's database as it loads, which is the test's own from here on.
    ({ addDemoCellar } = await import('../db/demo'));
    admin = connect(testPostgres!);
    dir = await mkdtemp(join(tmpdir(), 'dial-restore-'));
    config = {
      databaseUrl: process.env.DATABASE_URL!,
      backupsDir: join(dir, 'backups'),
      migrationsFolder,
      appVersion: '0.1.0',
    };
    await mkdir(config.backupsDir);

    // The first account is the admin.
    ada = await server.account('Europe/Berlin');
    bob = await server.account('America/New_York');
    await demo(server.db, ada, 'Europe/Berlin');
    await demo(server.db, bob, 'America/New_York');
    const settings = { mode: 'guided', caffeineHalfLifeHours: 4.5 };
    for (const as of [ada, bob]) {
      const saved = await server.request('user-settings', { method: 'PATCH', body: settings, as });
      expect(saved.status).toBe(200);
    }
    expect((await server.request('admin/invites', { body: {}, as: ada })).status).toBe(201);
    await sql`INSERT INTO verification (id, identifier, value, expires_at)
      VALUES ('v', 'someone', 'something', now())`;

    original = await everything();
    // Nothing is proved by a table without rows.
    for (const [table, rows] of Object.entries(original)) {
      expect(rows.length, table).toBeGreaterThan(0);
    }
    expect(await count('session')).toBeGreaterThan(0);
    backup = await createBackup(config, { kind: 'manual' });
  }, TURN_TIMEOUT);

  afterAll(async () => {
    for (const name of databases)
      await admin.unsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    for (const role of roles) await admin.unsafe(`DROP ROLE IF EXISTS "${role}"`);
    await admin?.end();
    await server?.stop();
    if (dir) await rm(dir, { recursive: true, force: true });
    await endTurn?.();
  });

  /** What changes after a backup: a bag is emptied, brews go, someone joins, the zone moves. */
  async function change() {
    await sql`UPDATE bags SET remaining_weight_grams = 0`;
    await sql`DELETE FROM brew_logs WHERE bar_id = ${bob.barId}`;
    await sql`UPDATE bars SET time_zone = 'Pacific/Auckland'`;
    await sql`INSERT INTO "user" (id, name, email)
      VALUES (${uuidv7()}, 'Eve', ${`${uuidv7()}@example.com`})`;
  }

  it('lists what a backup holds', async () => {
    const [{ brews }] = (await sql`
      SELECT count(*)::int AS brews FROM brew_logs WHERE deleted_at IS NULL`) as [
      { brews: number },
    ];
    expect(brews).toBeGreaterThan(100);
    expect((await listBackups(config)).find(({ name }) => name === backup)).toMatchObject({
      kind: 'manual',
      appVersion: '0.1.0',
      users: 2,
      brews,
      problem: null,
    });
  });

  it('puts back every row but the sessions, and keeps the database it replaced', async () => {
    await change();
    const changed = await everything();
    expect(changed).not.toEqual(original);
    const outcome = await restoreBackup(config, pathOf(backup));
    expect(await everything()).toEqual(original);
    // Sessions are not in the backup, and the ones from before the restore are gone too.
    expect(await count('session')).toBe(0);
    await expect.poll(scratch, { timeout: 30_000 }).toEqual([]);

    // What the restore replaced can itself be restored, which undoes it.
    expect(outcome.safetyBackup).toMatch(/-pre-restore(-\d+)?\.zip$/);
    await restoreBackup(config, pathOf(outcome.safetyBackup!));
    expect(await everything()).toEqual(changed);
    await restoreBackup(config, pathOf(backup));
    expect(await everything()).toEqual(original);
  });

  it('restores onto a new server, whose database is empty', async () => {
    const url = await database('empty');
    const outcome = await restoreBackup({ ...config, databaseUrl: url }, pathOf(backup));
    expect(outcome.safetyBackup).toBeNull();
    expect(await everythingAt(url)).toEqual(original);
  });

  it('restores onto a server with other accounts and brews, leaving none of them', async () => {
    const url = await database('other');
    const other = connect(url);
    try {
      const db = drizzle(other, { schema, casing: 'snake_case' });
      await migrate(db, { migrationsFolder });
      const [id, barId] = [uuidv7(), uuidv7()];
      await db.insert(schema.user).values({ id, name: 'Cy', email: 'cy@x.org', role: 'admin' });
      await db.insert(schema.bars).values({ id: barId, timeZone: 'Asia/Tokyo' });
      await db.insert(schema.barMembers).values({ barId, userId: id });
      await demo(db, { id, barId }, 'Asia/Tokyo');
    } finally {
      await other.end();
    }
    const outcome = await restoreBackup({ ...config, databaseUrl: url }, pathOf(backup));
    expect(outcome.safetyBackup).not.toBeNull();
    expect(await everythingAt(url)).toEqual(original);
  });

  it('restores as a plain owner of the database, who can make no roles', async () => {
    const owner = { role: `dial_backup_owner_${suffix}`, password: 'secret' };
    roles.push(owner.role);
    await admin.unsafe(`CREATE ROLE "${owner.role}" LOGIN PASSWORD 'secret' CREATEDB`);
    const url = await database('owned', owner);
    await restoreBackup({ ...config, databaseUrl: url }, pathOf(backup));
    expect(await everythingAt(url)).toEqual(original);
  });

  it('does not load a dump as a role that reaches the host without being a superuser', async () => {
    const powerful = { role: `dial_backup_powerful_${suffix}`, password: 'secret' };
    roles.push(powerful.role);
    await admin.unsafe(`CREATE ROLE "${powerful.role}" LOGIN PASSWORD 'secret' CREATEDB`);
    await admin.unsafe(`GRANT pg_read_server_files TO "${powerful.role}"`);
    const url = await database('powerful', powerful);
    await expect(restoreBackup({ ...config, databaseUrl: url }, pathOf(backup))).rejects.toThrow(
      /Restore with a superuser/,
    );
    expect(await everythingAt(url)).toEqual({});
  });

  it('brings a backup from before the newest migrations up to date', async () => {
    const then = await olderServer('older');
    const name = await createBackup(then, { kind: 'manual' });

    const url = await database('newer');
    await restoreBackup({ ...config, databaseUrl: url }, pathOf(name));
    const restored = await everythingAt(url);
    expect(Object.keys(restored)).toEqual(Object.keys(original));
    expect(restored.user).toHaveLength(1);
    // Its migrations are noted as done, so the server that starts on it runs none twice.
    expect((await databaseInfo(url)).latestMigration).toBe(
      (await databaseInfo(config.databaseUrl)).latestMigration,
    );
  });

  it('leaves the server as it was when a backup cannot be restored', async () => {
    await change();
    const changed = await everything();
    const sessions = await count('session');
    const safetyBackups = await kinds('pre-restore');
    const bytes = await readFile(pathOf(backup));
    const write = async (name: string, contents: Uint8Array) => {
      await writeFile(join(dir, name), contents);
      return join(dir, name);
    };

    // Damaged: one byte of the dump, somewhere in the middle.
    const damaged = Buffer.from(bytes);
    const at = damaged.indexOf('PGDMP') + 5000;
    damaged.writeUInt8(damaged.readUInt8(at) ^ 0xff, at);
    await expect(restoreBackup(config, await write('damaged.zip', damaged))).rejects.toThrow(
      /does not match its checksum/,
    );
    // Cut short, wherever the copying stopped.
    for (const part of [0.1, 0.5, 0.9]) {
      const cut = bytes.subarray(0, Math.floor(bytes.length * part));
      await expect(restoreBackup(config, await write('cut.zip', cut))).rejects.toThrow(/cut short/);
    }
    await expect(
      restoreBackup(config, await write('cut.zip', bytes.subarray(0, bytes.length - 1))),
    ).rejects.toThrow(/cut short/);
    // Not one of ours.
    await expect(
      restoreBackup(config, await write('photo.zip', Buffer.from('JFIF, not a zip'))),
    ).rejects.toThrow(/not a zip archive/);

    // From a newer version.
    const old = join(dir, 'no-migrations');
    await mkdir(join(old, 'meta'), { recursive: true });
    await writeFile(join(old, 'meta', '_journal.json'), '{"entries":[{"when":1}]}');
    await expect(
      restoreBackup({ ...config, migrationsFolder: old }, pathOf(backup)),
    ).rejects.toThrow(/made by a newer version of Dial/);
    // Onto a database that a newer version has migrated.
    await sql`INSERT INTO drizzle.__drizzle_migrations (hash, created_at)
      VALUES ('later', 9999999999999)`;
    await expect(restoreBackup(config, pathOf(backup))).rejects.toThrow(
      /migrated by a newer version/,
    );
    await sql`DELETE FROM drizzle.__drizzle_migrations WHERE hash = 'later'`;

    // The right checksums around a dump that is no dump, or one with nobody in charge.
    const nonsense = await archiveOf('nonsense', await write('dump', Buffer.from('nonsense')));
    await expect(restoreBackup(config, nonsense)).rejects.toThrow(/pg_restore failed/);
    const nobody = await database('nobody');
    const empty = connect(nobody);
    await migrate(drizzle(empty), { migrationsFolder });
    await empty.end();
    const dump = join(dir, DATABASE);
    await dumpDatabase(nobody, dump);
    await expect(restoreBackup(config, await archiveOf('nobody', dump))).rejects.toThrow(
      /no admin account/,
    );

    // With no room for it: a Postgres on the same disk would stop halfway.
    vi.mocked(statfs).mockResolvedValueOnce({ bavail: 80, bsize: 1024 * 1024 } as never);
    await expect(restoreBackup(config, pathOf(backup))).rejects.toThrow(/MB of free space/);

    // Nor with room for the copies of the data alone, and none for what Postgres logs meanwhile.
    const { size } = await databaseInfo(config.databaseUrl);
    const free = 64 * 1024 * 1024 + 6 * size;
    vi.mocked(statfs).mockResolvedValueOnce({ bavail: free, bsize: 1 } as never);
    await expect(restoreBackup(config, pathOf(backup))).rejects.toThrow(/MB of free space/);

    expect(await everything()).toEqual(changed);
    expect(await count('session')).toBe(sessions);
    // None got as far as replacing anything, so none cost a copy from before an earlier restore.
    expect(await kinds('pre-restore')).toEqual(safetyBackups);

    // Halfway through replacing the rows.
    const failure = { at: new Date().toISOString(), reason: 'A full disk.' };
    const state = await readUpdateState(config.backupsDir);
    await writeUpdateState(config.backupsDir, { ...state, failure });
    await sql`ALTER TABLE caffeine_entries ADD CONSTRAINT broken CHECK (false) NOT VALID`;
    await expect(restoreBackup(config, pathOf(backup))).rejects.toThrow(/psql failed/);
    await sql`ALTER TABLE caffeine_entries DROP CONSTRAINT broken`;
    // The old rows are back, so the copy of them is not kept, nor taken for the update's backup.
    expect(await kinds('pre-restore')).toEqual(safetyBackups);
    expect((await readUpdateState(config.backupsDir)).failure).toEqual(failure);
    expect(await everything()).toEqual(changed);
    expect(await count('session')).toBe(sessions);

    await expect.poll(scratch, { timeout: 30_000 }).toEqual([]);
    expect(await readdir(join(config.backupsDir, '.tmp'))).toEqual([]);
    await restoreBackup(config, pathOf(backup));
    expect(await everything()).toEqual(original);
    expect((await readUpdateState(config.backupsDir)).failure).toBeNull();
  });

  it('starts once as much is free as it said it needs', async () => {
    const free = (megabytes: number) =>
      vi.mocked(statfs).mockResolvedValueOnce({ bavail: megabytes, bsize: 1024 * 1024 } as never);
    await change();
    free(1);
    const refusal = await restoreBackup(config, pathOf(backup)).catch((error: Error) => error);
    const needed = Number(/needs about (\d+) MB of free space/.exec(String(refusal))?.[1]);
    // One more, as the database may have grown a little since: autovacuum adds to it.
    free(needed + 1);
    await restoreBackup(config, pathOf(backup));
    expect(await everything()).toEqual(original);
  });

  it('asks for the room that notes which repeat themselves take once written out', async () => {
    // As long as the app allows. Postgres compresses them, and the rows as text are not.
    await sql`
      INSERT INTO brew_logs
      SELECT (jsonb_populate_record(brew, jsonb_build_object(
        'id', gen_random_uuid(), 'notes', repeat('☕', 2000)))).*
      FROM brew_logs AS brew, generate_series(1, 8000)
      WHERE brew.id = (SELECT id FROM brew_logs LIMIT 1)`;
    const written = 8000 * 6000;
    const name = await createBackup(config, { kind: 'manual' });
    const { size } = (await openArchive(pathOf(name))).manifest.database;
    expect(written).toBeGreaterThan(1.5 * size);
    await restoreBackup(config, pathOf(backup));
    const free = (bytes: number) =>
      vi.mocked(statfs).mockResolvedValue({ bavail: Math.floor(bytes), bsize: 1 } as never);
    try {
      // Enough for a backup of this size whose text is no longer than that.
      free(64 * MB + 7.5 * size);
      const refusal = String(await restoreBackup(config, pathOf(name)).catch((error) => error));
      const needed = Number(/needs about (\d+) MB of free space/.exec(refusal)?.[1]) * MB;
      expect(needed).toBeGreaterThan(5 * size + written);
      // Says so at once on a full disk, not only after room was made for the rest.
      free(0);
      await expect(restoreBackup(config, pathOf(name))).rejects.toThrow(
        `needs about ${needed / MB} MB of free space`,
      );
      expect(await everything()).toEqual(original);
      expect(await scratch()).toEqual([]);
      expect(await work()).toEqual([]);
      free(needed + MB);
      await restoreBackup(config, pathOf(name));
    } finally {
      vi.mocked(statfs).mockReset();
    }
    await restoreBackup(config, pathOf(backup));
    expect(await everything()).toEqual(original);
  });

  it('makes no safety backup for a backup whose tables do not match', async () => {
    const safetyBackups = await kinds('pre-restore');
    await sql`CREATE TABLE operators_own (a int)`;
    try {
      await expect(restoreBackup(config, pathOf(backup))).rejects.toThrow(/tables do not match/);
    } finally {
      await sql`DROP TABLE operators_own`;
    }
    expect(await kinds('pre-restore')).toEqual(safetyBackups);
  });

  it('keeps the safety backup when nobody can say whether the old rows are back', async () => {
    const newest = async () => (await kinds('pre-restore'))[0];
    const before = await newest();
    const failure = { at: new Date().toISOString(), reason: 'A full disk.' };
    const state = await readUpdateState(config.backupsDir);
    await writeUpdateState(config.backupsDir, { ...state, failure });
    const reader = await hold('SELECT 1 FROM bags');
    try {
      const restore = expect(restoreBackup(config, pathOf(backup))).rejects.toThrow(/psql failed/);
      await untilWaiting();
      const [pid] = await waiting();
      await admin`SELECT pg_terminate_backend(${pid!})`;
      await restore;
    } finally {
      await reader.end();
    }
    expect(await newest()).not.toBe(before);
    expect((await readUpdateState(config.backupsDir)).failure).toBeNull();
    expect(await everything()).toEqual(original);
  });

  it('keeps the safety backup of a database that it had to migrate first', async () => {
    const behind = { ...(await olderServer('behind')), migrationsFolder };
    const db = connect(behind.databaseUrl);
    const before = await kinds('pre-restore');
    try {
      await db`ALTER TABLE "user" ADD CONSTRAINT broken CHECK (false) NOT VALID`;
      await expect(restoreBackup(behind, pathOf(backup))).rejects.toThrow(/psql failed/);
      expect(await db`SELECT id FROM "user"`).toEqual([{ id: 'old' }]);
    } finally {
      await db.end();
    }
    // It alone has the data as it was before the migrations.
    expect(await kinds('pre-restore')).toHaveLength(before.length + 1);
  });

  it('loses nothing to a restore that is killed halfway, and clears up after it', async () => {
    await change();
    const changed = await everything();
    // It gets as far as emptying the tables, and waits there.
    const reader = await hold('SELECT 1 FROM bags');
    const killed = spawn(
      'node_modules/.bin/tsx',
      ['src/backups/cli.ts', 'restore', pathOf(backup), '--yes'],
      {
        detached: true,
        stdio: 'ignore',
        env: {
          ...process.env,
          DATABASE_URL: config.databaseUrl,
          DIAL_BACKUPS_DIR: config.backupsDir,
        },
      },
    );
    const ended = new Promise((resolve) => killed.once('exit', resolve));
    try {
      await untilWaiting();
    } finally {
      process.kill(-killed.pid!, 'SIGKILL');
      await ended;
      await reader.end();
    }
    expect(await everything()).toEqual(changed);
    expect(await scratch()).toHaveLength(2);
    const [left] = await work();
    expect(left).toBeDefined();

    // Minutes later nobody has said that they still work there.
    const then = new Date(Date.now() - 10 * 60_000);
    for (const path of ['working', '.']) {
      await utimes(join(config.backupsDir, '.tmp', left!, path), then, then);
    }
    await restoreBackup(config, pathOf(backup));
    expect(await everything()).toEqual(original);
    expect(await scratch()).toEqual([]);
    expect(await work()).toEqual([]);
  });

  it('has Postgres let go of the tables soon after a restore whose container is gone', async () => {
    // Only a lost network shows it, so this reads what the session that holds the locks has set.
    await sql.unsafe(`
      CREATE FUNCTION say_timeouts() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'quiet for %, unanswered for %',
        current_setting('tcp_keepalives_idle'), current_setting('tcp_user_timeout'); END $$;
      CREATE TRIGGER say BEFORE INSERT ON bags FOR EACH ROW EXECUTE FUNCTION say_timeouts()`);
    try {
      await expect(restoreBackup(config, pathOf(backup))).rejects.toThrow(
        /quiet for 20s?, unanswered for 50(s|000)/,
      );
    } finally {
      await sql`DROP FUNCTION say_timeouts() CASCADE`;
    }
  });

  it('gives up on a table that something else holds for good', async () => {
    const before = await everything();
    // One that the server asks for itself, and one that only the dump needs.
    for (const [table, error] of [
      ['brew_logs', /lock timeout/],
      ['grinders', /statement timeout/],
    ] as const) {
      const writer = await hold(`LOCK TABLE ${table} IN ACCESS EXCLUSIVE MODE`);
      await expect(createBackup(config, { kind: 'manual' }))
        .rejects.toThrow(error)
        .finally(() => writer.end());
    }
    // Reading a table is enough to keep a restore from emptying it.
    const reader = await hold('SELECT 1 FROM bags');
    await expect(restoreBackup(config, pathOf(backup)))
      .rejects.toThrow(/lock timeout/)
      .finally(() => reader.end());
    expect(await everything()).toEqual(before);
  });

  it('gives up on a held table also when its connection was cut off on the way', async () => {
    const before = await everything();
    const workDir = await mkdtemp(join(dir, 'work-'));
    const dumpFile = join(workDir, DATABASE);
    await extractFile(await openArchive(pathOf(backup)), DATABASE, dumpFile);
    const holders: postgres.Sql[] = [];
    try {
      const restoring = restoreDatabase(config.databaseUrl, dumpFile, {
        workDir,
        migrationsFolder,
        migrated: true,
        // The restore's own connection has had nothing to do since before the dump was loaded.
        beforeReplace: async () => {
          const ended = await admin`
            SELECT pg_terminate_backend(pid) FROM pg_stat_activity
            WHERE application_name LIKE 'dial_restore_%'`;
          expect(ended).toHaveLength(1);
          holders.push(await hold('LOCK TABLE drizzle.__drizzle_migrations'));
        },
      });
      const error: unknown = await restoring.then(
        () => null,
        (reason: unknown) => reason,
      );
      expect(`${error} ${error instanceof Error ? error.cause : ''}`).toMatch(/lock timeout/);
    } finally {
      for (const holder of holders) await holder.end();
    }
    expect(await everything()).toEqual(before);
    expect(await scratch()).toEqual([]);
  }, 30_000);

  /**
   * Another way to the server's database, which can be cut without touching Postgres itself: when
   * told to, or once `cutAt` picks what a client sends. One that still `listens` takes connections all the
   * same, and closes them at once.
   */
  async function proxied({
    listens = false,
    cutAt,
  }: {
    listens?: boolean;
    cutAt?: (sent: string) => boolean;
  } = {}) {
    const real = new URL(config.databaseUrl);
    const sockets: Socket[] = [];
    let away = false;
    const cut = () => {
      away = true;
      if (!listens) proxy.close();
      for (const socket of sockets) socket.destroy();
    };
    const proxy = createServer((client) => {
      client.on('error', () => {});
      if (away) return void client.destroy();
      const postgres = createConnection(Number(real.port || 5432), real.hostname);
      sockets.push(
        client,
        postgres.on('error', () => {}),
      );
      client.on('data', (sent) => {
        if (cutAt?.(sent.toString('latin1'))) cut();
      });
      client.pipe(postgres).pipe(client);
    }).listen(0, '127.0.0.1');
    await once(proxy, 'listening');
    const url = new URL(real);
    url.hostname = '127.0.0.1';
    url.port = String((proxy.address() as AddressInfo).port);
    /** Turns connections away for good, which ends whatever still tries. */
    const close = () => {
      cut();
      proxy.close();
    };
    return { url: url.href, cut, close };
  }
  /** What nobody could clear up after a restore that lost Postgres, the next look does. */
  const untilCleared = () =>
    expect
      .poll(async () => {
        await dropLeftScratch(config.databaseUrl);
        return scratch();
      }, CLEARING)
      .toEqual([]);

  it('ends when Postgres goes away in the middle, and leaves a copy that can be cleared', async () => {
    await change();
    const changed = await everything();
    const { url, cut } = await proxied();
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const holder = await hold('LOCK TABLE drizzle.__drizzle_migrations');
    try {
      const restore = restoreDatabaseThrough(url);
      await untilWaiting();
      cut();
      expect(await restore).toBeInstanceOf(Error);
    } finally {
      await holder.end();
      logged.mockRestore();
    }
    expect(await everything()).toEqual(changed);
    expect(await scratch()).toHaveLength(2);
    await untilCleared();
  }, 60_000);

  /** Restores as the app does, through a proxy, and says whether that came to an end. */
  async function restoreInApp(url: string) {
    const { backupConfig } = await import('./config');
    const { runRestore } = await import('./service');
    const own = { ...backupConfig };
    Object.assign(backupConfig, config, { databaseUrl: url });
    const restore = runRestore(backup, null).finally(() => Object.assign(backupConfig, own));
    const ended = () => {
      const never = new Promise((resolve) => setTimeout(resolve, 20_000, 'still running'));
      return Promise.race([restore.then(() => 'ended'), never]);
    };
    return { restore, ended };
  }
  const answers = async () => (await server.request('auth/get-session')).status;

  it('gives up when a proxy closes each new connection, and the server answers again', async () => {
    await change();
    const changed = await everything();
    const { url, cut, close } = await proxied({ listens: true });
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const reader = await hold('SELECT 1 FROM bags');
    const { restore, ended } = await restoreInApp(url);
    try {
      await untilWaiting();
      expect(await answers()).toBe(503);
      cut();
      expect(await ended()).toBe('ended');
      expect(await answers()).toBe(200);
    } finally {
      close();
      await reader.end();
      await restore;
      logged.mockRestore();
    }
    const { backupOverview } = await import('./service');
    expect((await backupOverview()).lastRestore?.error).toBeTruthy();
    expect(await everything()).toEqual(changed);
    await untilCleared();
  }, 60_000);

  it.each([
    ['drops its copy', (sent: string) => sent.includes('DROP DATABASE')],
    // A connection found cut then opens again for what follows, or tries to.
    [
      'sees whether Postgres is there',
      // The dump's own script sets it to 0.
      (sent: string, loaded: boolean) => loaded && sent.includes('SET lock_timeout = 5000'),
    ],
  ])(
    'gives up too when that begins as it %s, with the backup in place',
    async (_, at) => {
      await change();
      let loaded = false;
      const { url, close } = await proxied({
        listens: true,
        cutAt: (sent) => {
          loaded ||= sent.includes('TRUNCATE');
          return at(sent, loaded);
        },
      });
      const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
      const { restore, ended } = await restoreInApp(url);
      try {
        expect(await ended()).toBe('ended');
        expect(await answers()).toBe(200);
      } finally {
        close();
        await restore;
        logged.mockRestore();
      }
      expect(await everything()).toEqual(original);
      await untilCleared();
    },
    60_000,
  );

  /** Up to the step where the restore's own connection asks for the migrations. */
  async function restoreDatabaseThrough(url: string) {
    const workDir = await mkdtemp(join(dir, 'work-'));
    const dumpFile = join(workDir, DATABASE);
    await extractFile(await openArchive(pathOf(backup)), DATABASE, dumpFile);
    return restoreDatabase(url, dumpFile, { workDir, migrationsFolder, migrated: true }).catch(
      (error: unknown) => error,
    );
  }

  it('is seen to be under way by the name of its scratch copy, whatever the URL says', async () => {
    const url = new URL(config.databaseUrl);
    url.searchParams.set('application_name', 'dial');
    const reader = await hold('SELECT 1 FROM bags');
    const restore = restoreBackup({ ...config, databaseUrl: url.href }, pathOf(backup));
    try {
      await untilWaiting();
      // As another server on the same Postgres does when it starts.
      await dropLeftScratch(config.databaseUrl);
      expect(await scratch()).toHaveLength(2);
    } finally {
      await reader.end();
      await restore;
    }
  });

  it('never takes the scratch database of a restore that starts or runs meanwhile', async () => {
    await change();
    let restoring = true;
    let besideScratch = 0;
    /** The copy that a restore holds a connection for. */
    const inUse = async () =>
      (
        await admin`
          SELECT datname AS name FROM pg_database
          WHERE datname LIKE 'dial_restore_%'
            AND datname IN (SELECT application_name FROM pg_stat_activity)`
      ).map(({ name }) => name as string);
    // As the server's look each minute, only all the time.
    const look = async () => {
      while (restoring) {
        const [before] = await inUse();
        await dropLeftScratch(config.databaseUrl);
        if (before && (await inUse()).includes(before)) besideScratch += 1;
      }
    };
    const restored = restoreBackup(config, pathOf(backup)).finally(() => {
      restoring = false;
    });
    await Promise.all([restored, look()]);
    expect(besideScratch).toBeGreaterThan(0);
    expect(await everything()).toEqual(original);
    expect(await scratch()).toEqual([]);
  });

  it('keeps the copy that it is loading when the connection beside it is cut', async () => {
    await change();
    const database = new URL(config.databaseUrl).pathname.slice(1);
    // Takes its time again as the backup loads. Views are not among the tables that must match.
    await sql`CREATE MATERIALIZED VIEW slow AS SELECT pg_sleep(2)::text AS slept`;
    try {
      const slow = await createBackup(config, { kind: 'manual' });
      const restoring = restoreBackup(config, pathOf(slow)).then(() => 'restored', String);
      const loading = async () =>
        (
          await admin`
            SELECT datname AS name FROM pg_stat_activity
            WHERE datname LIKE 'dial_restore_%' AND query LIKE '%REFRESH MATERIALIZED VIEW%'`
        )[0]?.name as string | undefined;
      await expect.poll(loading, { timeout: 30_000 }).toBeDefined();
      const copy = (await loading())!;
      const [set] = await admin`
        SELECT array_to_string(setconfig, ' ') AS config FROM pg_db_role_setting
        JOIN pg_database ON pg_database.oid = setdatabase WHERE datname = ${copy}`;
      expect(
        await admin`
          SELECT pg_terminate_backend(pid, 5000) AS cut FROM pg_stat_activity
          WHERE application_name = ${copy} AND datname = ${database}`,
      ).toEqual([{ cut: true }]);
      // As another server on the same Postgres does when it starts.
      await dropLeftScratch(config.databaseUrl);
      expect(await restoring).toBe('restored');
      // Only a lost network shows how soon Postgres lets go of what loads it.
      expect(set?.config).toMatch(/tcp_keepalives_idle=20.*tcp_user_timeout=50000/);
    } finally {
      await sql`DROP MATERIALIZED VIEW slow`;
    }
    expect(await scratch()).toEqual([]);
    await restoreBackup(config, pathOf(backup));
    expect(await everything()).toEqual(original);
  });

  it('clears away the copy that a killed restore left, and not one in use', async () => {
    const [left, used] = ['a', 'b'].map((id) => `dial_restore_${id}${suffix.slice(1)}`);
    for (const name of [left, used]) {
      await admin.unsafe(`CREATE ROLE "${name}"`);
      await admin.unsafe(`CREATE DATABASE "${name}" OWNER "${name}"`);
    }
    const restoring = postgres(testPostgres!, { max: 1, connection: { application_name: used! } });
    try {
      await restoring`SELECT 1`;
      await dropLeftScratch(config.databaseUrl);
      expect(await scratch()).toEqual([used, used]);
    } finally {
      await restoring.end();
    }
    await expect
      .poll(async () => {
        await dropLeftScratch(config.databaseUrl);
        return scratch();
      }, CLEARING)
      .toEqual([]);
  });

  describe('before an update', () => {
    let updating: BackupConfig;
    const quick = { retryMs: 1 };
    let folder = 0;
    const fresh = async () => {
      const backupsDir = join(dir, `update-${folder++}`);
      await mkdir(backupsDir);
      updating = { ...config, backupsDir };
    };
    const updateBackups = async () => (await listBackups(updating)).map(({ name }) => name);

    it('backs up once for a new release, however often the server restarts', async () => {
      await fresh();
      // The first start of this release: nothing has run here before.
      expect(await backUpBeforeUpdate(updating, 2)).toBeNull();
      await finishUpdate(updating);
      expect(await backUpBeforeUpdate(updating, 2)).toBeNull();

      const next = { ...updating, appVersion: '0.2.0' };
      const name = await backUpBeforeUpdate(next, 2);
      expect(name).toMatch(/-update\.zip$/);
      // It never got to start, all day long: the data is the same and has its backup.
      const tomorrow = Date.now() + 24 * 60 * 60 * 1000;
      expect(await backUpBeforeUpdate(next, 2, { now: tomorrow })).toBeNull();
      expect(await updateBackups()).toEqual([name]);

      // Started in the end, and later updated again.
      await finishUpdate(next);
      expect(await backUpBeforeUpdate(next, 2, { now: tomorrow })).toBeNull();
      const later = { ...next, appVersion: '0.3.0' };
      expect(await backUpBeforeUpdate(later, 2, { now: tomorrow })).not.toBeNull();
      await finishUpdate(later);
      const last = await backUpBeforeUpdate({ ...later, appVersion: '0.4.0' }, 2, {
        now: tomorrow,
      });
      // Only so many are kept.
      expect(await updateBackups()).toHaveLength(2);
      expect(await updateBackups()).toContain(last);
      expect(await updateBackups()).not.toContain(name);
    });

    it('takes a backup made just before the update, but not one from before the last', async () => {
      await fresh();
      await finishUpdate(updating);
      const next = { ...updating, appVersion: '0.2.0' };
      const first = await backUpBeforeUpdate(next, 9);
      expect(first).not.toBeNull();
      await finishUpdate(next, new Date(Date.now() + 1000));
      // Minutes later a fix for it comes, and the data has changed.
      const fix = { ...updating, appVersion: '0.2.1' };
      const second = await backUpBeforeUpdate(fix, 9, { now: Date.now() + 60_000 });
      expect(second).not.toBeNull();
      await finishUpdate(fix, new Date(Date.now() - 60_000));
      // One the host's script made on its way to the next.
      await createBackup(updating, { kind: 'update' });
      expect(await backUpBeforeUpdate({ ...updating, appVersion: '0.3.0' }, 9)).toBeNull();
    });

    /** With the newest migration still to run. */
    async function withMigration(action: () => Promise<void>) {
      const [latest] = await sql`
        DELETE FROM drizzle.__drizzle_migrations
        WHERE created_at = (SELECT max(created_at) FROM drizzle.__drizzle_migrations)
        RETURNING hash, created_at`;
      try {
        await action();
      } finally {
        await sql`INSERT INTO drizzle.__drizzle_migrations (hash, created_at)
          VALUES (${latest!.hash}, ${latest!.created_at})`;
      }
    }

    it('counts an image without a release as another one than those that have it', async () => {
      await fresh();
      const unreleased = { ...updating, appVersion: null };
      await finishUpdate(unreleased);
      expect(await backUpBeforeUpdate(unreleased, 9)).toBeNull();
      expect(await backUpBeforeUpdate(updating, 9)).toMatch(/-update\.zip$/);
      await finishUpdate(updating, new Date(Date.now() + 1000));
      expect(await backUpBeforeUpdate(updating, 9)).toBeNull();
      // It runs again in between, and the data changes.
      await finishUpdate(unreleased, new Date(Date.now() + 2000));
      expect(await backUpBeforeUpdate(updating, 9)).toMatch(/-update/);
      await finishUpdate(updating, new Date(Date.now() + 3000));
      expect(await backUpBeforeUpdate(unreleased, 9)).toMatch(/-update/);
      expect(await updateBackups()).toHaveLength(3);
    });

    it('counts a waiting migration as an update, whatever the release says', async () => {
      await fresh();
      const unreleased = { ...updating, appVersion: null };
      await withMigration(async () => {
        expect(await backUpBeforeUpdate(unreleased, 2)).toMatch(/-update\.zip$/);
      });
    });

    it('takes a backup made just before for one update only, also without a release', async () => {
      await fresh();
      const unreleased = { ...updating, appVersion: null };
      await createBackup(unreleased, { kind: 'update' });
      await withMigration(async () => {
        expect(await backUpBeforeUpdate(unreleased, 9)).toBeNull();
      });
      await finishUpdate(unreleased, new Date(Date.now() + 1000));
      await withMigration(async () => {
        expect(await backUpBeforeUpdate(unreleased, 9)).toMatch(/-update/);
      });
    });

    it('knows of an update without a release or a backup of its own', async () => {
      await fresh();
      const unreleased = { ...updating, appVersion: null };
      await createBackup(unreleased, { kind: 'update' });
      // Update backups are off for this one, so nothing looks for its backup.
      await finishUpdate(unreleased, new Date(Date.now() + 1000));
      await withMigration(async () => {
        expect(await backUpBeforeUpdate(unreleased, 9)).toMatch(/-update/);
      });
    });

    it('knows that a server which makes no such backups has started since', async () => {
      await fresh();
      await finishUpdate(updating);
      const next = { ...updating, appVersion: '0.2.0' };
      const first = await backUpBeforeUpdate(next, 9);
      expect(first).not.toBeNull();
      // It does not start, and the old version runs on without them for a while.
      await promisify(execFile)('node_modules/.bin/tsx', ['src/db/migrate.ts'], {
        env: {
          ...process.env,
          DATABASE_URL: updating.databaseUrl,
          DIAL_BACKUPS_DIR: updating.backupsDir,
          DIAL_VERSION: updating.appVersion!,
          DIAL_UPDATE_BACKUPS: 'false',
        },
      });
      expect(await backUpBeforeUpdate(next, 9)).not.toBeNull();
      expect(await updateBackups()).toHaveLength(2);
    });

    it('lets the server start when the backup cannot be made, and says so', async () => {
      await fresh();
      await finishUpdate(updating);
      const next = { ...updating, appVersion: '0.2.0' };
      const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
      const path = process.env.PATH;
      try {
        process.env.PATH = '/nowhere';
        expect(await backUpBeforeUpdate(next, 2, quick)).toBeNull();
        expect(logged.mock.calls.flat().join()).toMatch(/Updating without a backup/);
        // Nor when even the notes about it cannot be written.
        const missing = { ...next, backupsDir: '/proc/nowhere' };
        expect(await backUpBeforeUpdate(missing, 2, quick)).toBeNull();
        await finishUpdate(missing);
      } finally {
        process.env.PATH = path;
        logged.mockRestore();
      }
      expect((await readUpdateState(updating.backupsDir)).failure?.reason).toMatch(
        /pg_dump is not installed/,
      );
      await finishUpdate(next);
      expect((await readUpdateState(updating.backupsDir)).failure).not.toBeNull();
      // Any backup since is as good.
      await createBackup(next, { kind: 'manual' });
      expect(await readUpdateState(updating.backupsDir)).toMatchObject({
        version: '0.2.0',
        failure: null,
      });
    });

    it('stops trying when each attempt took the server down with it', async () => {
      await fresh();
      await finishUpdate(updating);
      await writeFile(
        join(updating.backupsDir, 'update.json'),
        JSON.stringify({ ...(await readUpdateState(updating.backupsDir)), attempts: 3 }),
      );
      const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
      expect(await backUpBeforeUpdate({ ...updating, appVersion: '0.2.0' }, 2, quick)).toBeNull();
      logged.mockRestore();
      expect(await updateBackups()).toEqual([]);
      expect((await readUpdateState(updating.backupsDir)).failure?.reason).toMatch(/stopped/);
    });
  });
});
