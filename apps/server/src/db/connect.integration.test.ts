import { type ChildProcess, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import {
  type AddressInfo,
  createConnection,
  createServer,
  type Server,
  type Socket,
} from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import type postgres from 'postgres';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { connect } from './connect';
import { migrationsFolder } from './migrations';
import { nudgeWalAfterCommits } from './walNudge';

const base = process.env.DIAL_TEST_POSTGRES;

async function freePort() {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  server.close();
  await once(server, 'close');
  return port;
}

describe.skipIf(!base)('the server on Postgres', () => {
  const name = `dial_connect_${randomUUID().replaceAll('-', '')}`;
  let control: postgres.Sql;
  let url: URL;
  let backupsDir: string;

  beforeAll(async () => {
    backupsDir = await mkdtemp(join(tmpdir(), 'dial-connect-'));
    control = connect(base!, { max: 1 });
    // A plain owner. As it starts, a superuser's server would clear away what the backup tests, which
    // may run meanwhile, have left on this Postgres.
    await control.unsafe(`CREATE ROLE ${name} LOGIN PASSWORD '${name}'`);
    await control.unsafe(`CREATE DATABASE ${name} OWNER ${name}`);
    url = new URL(base!);
    url.pathname = name;
    url.username = name;
    url.password = name;
    const sql = connect(url.href, { max: 1, onnotice: () => {} });
    await migrate(drizzle(sql), { migrationsFolder });
    await sql.end();
  }, 60_000);
  afterAll(async () => {
    if (backupsDir) await rm(backupsDir, { recursive: true, force: true });
    if (control) {
      await control.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await control.unsafe(`DROP ROLE IF EXISTS ${name}`);
      await control.end();
    }
  }, 60_000);

  it('commits, and then checks on the WAL sender', async () => {
    const queries: string[] = [];
    const sql = connect(url.href, { max: 1, debug: (_, query) => queries.push(query) });
    nudgeWalAfterCommits(sql, 10);
    try {
      await sql.begin((tx) => tx`CREATE TABLE committed AS SELECT 1 AS id`);
      await expect
        .poll(() => queries.some((query) => query.includes('pg_stat_replication')))
        .toBe(true);
      expect(await sql`SELECT id FROM committed`).toEqual([{ id: 1 }]);
    } finally {
      await sql`DROP TABLE IF EXISTS committed`;
      await sql.end();
    }
  });

  describe('when it is cut off', () => {
    let relay: Server | undefined;
    let child: ChildProcess | undefined;
    const pairs = new Set<Socket[]>();

    afterEach(async () => {
      if (child && child.exitCode === null && child.signalCode === null) {
        child.kill('SIGKILL');
        await once(child, 'exit');
      }
      relay?.close();
      for (const pair of pairs) for (const socket of pair) socket.destroy();
    });

    /** A way to Postgres that is shut with all its connections at the first message `at` picks. */
    async function relayed(at: (message: string, from: 'server' | 'postgres') => boolean) {
      let shut = false;
      let onShut = () => {};
      const cut = new Promise<void>((resolve) => (onShut = resolve));
      const open = async (port: number) => {
        relay = createServer((server) => {
          const postgres = createConnection(Number(url.port || 5432), url.hostname);
          const pair = [server, postgres];
          pairs.add(pair);
          const pass = (from: Socket, to: Socket, side: 'server' | 'postgres') =>
            from
              .on('error', () => {})
              .on('close', () => to.destroy())
              .on('data', (data) => {
                if (shut || !at(data.toString('latin1'), side)) return void to.write(data);
                shut = true;
                relay!.close();
                // What Postgres said last still arrives, as before any end of a connection.
                if (side === 'postgres') to.write(data);
                for (const pair of pairs) for (const socket of pair) socket.destroySoon();
                pairs.clear();
                onShut();
              });
          pass(server, postgres, 'server');
          pass(postgres, server, 'postgres');
        }).listen(port, '127.0.0.1');
        await once(relay, 'listening');
        return (relay.address() as AddressInfo).port;
      };
      const port = await open(0);
      const through = new URL(url);
      through.hostname = '127.0.0.1';
      through.port = String(port);
      return { url: through.href, cut, reopen: () => open(port) };
    }

    it.each<[string, Parameters<typeof relayed>[0]]>([
      // This was the package's own, for the types of arrays.
      [
        'at the first query of a connection',
        (message, from) => from === 'server' && /^[PQ]/.test(message),
      ],
      ['in a transaction', (message, from) => from === 'postgres' && /BEGIN/.test(message)],
    ])(
      '%s, it stays up and works again',
      async (_, at) => {
        const way = await relayed(at);
        const port = await freePort();
        const server = spawn('node', ['--import', 'tsx', 'src/index.ts'], {
          env: {
            ...process.env,
            DATABASE_URL: way.url,
            PORT: String(port),
            WEB_DIST_DIR: '',
            // Not the stack's own, whose schedule it would follow.
            DIAL_BACKUPS_DIR: backupsDir,
          },
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        child = server;
        let log = '';
        for (const stream of [server.stdout, server.stderr])
          stream.on('data', (chunk) => (log += chunk));
        const ended = once(server, 'exit').then(() => 'ended');

        const ask = (path: string, body: object) =>
          fetch(`http://127.0.0.1:${port}/api/auth/${path}`, {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              origin: process.env.BETTER_AUTH_URL!,
            },
            body: JSON.stringify({
              email: 'nobody@example.com',
              password: 'not-a-password',
              ...body,
            }),
            signal: AbortSignal.timeout(2000),
          }).then(
            ({ status }) => status,
            () => null,
          );
        const up = () => log.includes('listening on');
        await expect.poll(up, { timeout: 20_000, interval: 50 }).toBe(true);
        // Makes the account in a transaction.
        void ask('sign-up/email', { name: '' });
        expect(await Promise.race([way.cut.then(() => 'cut'), ended]), log).toBe('cut');
        const later = new Promise((resolve) => setTimeout(resolve, 1000, 'still up'));
        expect(await Promise.race([later, ended]), log).toBe('still up');
        await way.reopen();
        // Refused, which only the database can tell.
        const signIn = () => ask('sign-in/email', {});
        await expect.poll(signIn, { timeout: 25_000, interval: 200 }).toBe(401);
        expect(server.exitCode, log).toBeNull();
      },
      45_000,
    );
  });
});
