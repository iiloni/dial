import { type ChildProcess, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { type AddressInfo, createConnection, createServer, type Server, Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { API_PROTOCOL_HEADER, API_PROTOCOL_VERSION, txidResponseSchema } from '@dial/shared';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import type postgres from 'postgres';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { expectTxid, startTestServer, type TestAccount, type TestServer } from '../testing/server';
import { connect } from './connect';
import { migrationsFolder } from './migrations';
import { nudgeWalAfterCommits } from './walNudge';

async function freePort() {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  server.close();
  await once(server, 'close');
  return port;
}

const base = process.env.DIAL_TEST_POSTGRES;
type Side = 'server' | 'postgres';
type At = (message: string, from: Side) => boolean;

describe.skipIf(!base)('the server when its connections to Postgres are cut', () => {
  const name = `dial_connect_${randomUUID().replaceAll('-', '')}`;
  let control: postgres.Sql;
  let sql: postgres.Sql;
  let direct: string;
  let dir: string;
  let relay: Server;
  let server: ChildProcess;
  let log = '';
  let token = '';
  const pairs = new Set<Socket[]>();
  let cutAt: At | null = null;
  let away = false;

  /** A way to Postgres that is shut, with all its connections, at the first message `cutAt` picks. */
  function pass(from: Socket, to: Socket, side: Side) {
    from
      .on('error', () => {})
      .on('close', () => to.destroy())
      .on('data', (data) => {
        if (away) return;
        if (!cutAt?.(data.toString('latin1'), side)) return void to.write(data);
        away = true;
        cutAt = null;
        closeAll();
      });
  }
  /** Closes them, and waits until the server has closed its ends too, however busy it is. */
  async function renew() {
    const closed = [...pairs].map(async ([client]) => {
      if (client!.destroyed) return;
      // Not `once` of `node:events`, which an answer that comes too late to be passed on would fail.
      const gone = new Promise((resolve) => client!.once('close', resolve));
      client!.end();
      await gone;
    });
    pairs.clear();
    await Promise.all(closed);
  }
  function closeAll() {
    for (const pair of pairs) for (const socket of pair) socket.destroySoon();
    pairs.clear();
  }

  const address = () => /listening on (http:\S+)/.exec(log)?.[1];
  const send = (path: string, body: object) =>
    fetch(`${address()}${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: process.env.BETTER_AUTH_URL!,
        [API_PROTOCOL_HEADER]: String(API_PROTOCOL_VERSION),
        ...(token && { authorization: `Bearer ${token}` }),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(25_000),
    });

  beforeAll(async () => {
    control = connect(base!, { max: 1 });
    // A plain owner. As it starts, a superuser's server would clear away what the backup tests, which
    // may run meanwhile, have left on this Postgres.
    await control.unsafe(`CREATE ROLE ${name} LOGIN PASSWORD '${name}'`);
    await control.unsafe(`CREATE DATABASE ${name} OWNER ${name}`);
    const url = new URL(base!);
    Object.assign(url, { pathname: name, username: name, password: name });
    direct = url.href;
    sql = connect(direct, { max: 1, onnotice: () => {} });
    await migrate(drizzle(sql), { migrationsFolder });
    dir = await mkdtemp(join(tmpdir(), 'dial-connect-'));

    relay = createServer((client) => {
      if (away) return void client.on('error', () => {}).destroy();
      const way = createConnection(Number(url.port || 5432), url.hostname);
      pairs.add([client, way]);
      pass(client, way, 'server');
      pass(way, client, 'postgres');
    }).listen(0, '127.0.0.1');
    await once(relay, 'listening');
    const through = new URL(url);
    through.hostname = '127.0.0.1';
    through.port = String((relay.address() as AddressInfo).port);
    const port = await freePort();
    server = spawn('node', ['--import', 'tsx', 'src/index.ts'], {
      env: {
        ...process.env,
        DATABASE_URL: through.href,
        PORT: String(port),
        WEB_DIST_DIR: '',
        // Not the stack's own, whose schedule it would follow.
        DIAL_BACKUPS_DIR: dir,
        REGISTRATION: 'open',
        AUTH_RATE_LIMIT: 'false',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    for (const stream of [server.stdout!, server.stderr!])
      stream.on('data', (chunk) => (log += chunk));
    await vi.waitFor(() => expect(address(), log).toBeDefined(), { timeout: 20_000 });
    const signedUp = await send('/api/auth/sign-up/email', {
      name: 'Ada',
      email: 'ada@example.com',
      password: 'made-up-password',
    });
    token = signedUp.headers.get('set-auth-token') ?? '';
    expect(token).not.toBe('');
  }, 60_000);

  afterAll(async () => {
    if (server && server.exitCode === null && server.signalCode === null) {
      server.kill('SIGKILL');
      await once(server, 'exit');
    }
    relay?.close();
    closeAll();
    await sql?.end();
    if (control) {
      await control.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await control.unsafe(`DROP ROLE IF EXISTS ${name}`);
      await control.end();
    }
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  it('commits, and then checks on the WAL sender', async () => {
    const queries: string[] = [];
    const sql = connect(direct, { max: 1, debug: (_, query) => queries.push(query) });
    nudgeWalAfterCommits(sql, 10);
    try {
      await sql.begin((tx) => tx`CREATE TABLE committed AS SELECT 1 AS id`);
      await expect
        .poll(() => queries.some((query) => query.includes('pg_stat_replication')), {
          timeout: 4000,
        })
        .toBe(true);
      expect(await sql`SELECT id FROM committed`).toEqual([{ id: 1 }]);
    } finally {
      await sql`DROP TABLE IF EXISTS committed`;
      await sql.end();
    }
  });

  it.each<[string, At, boolean]>([
    [
      'before its transaction',
      (message, from) => from === 'server' && /begin/.test(message),
      false,
    ],
    ['as it begins', (message, from) => from === 'postgres' && /BEGIN/.test(message), false],
    ['as it writes', (message, from) => from === 'server' && /insert into/.test(message), false],
    ['before it is saved', (message, from) => from === 'server' && /commit/.test(message), false],
    ['once it was saved', (message, from) => from === 'postgres' && /COMMIT/.test(message), true],
  ])(
    'stays up, and takes a change again that was cut off %s',
    async (_, at, saved) => {
      const drink = {
        id: uuidv7(),
        source: 'preset',
        consumedAt: new Date().toISOString(),
        label: 'Tea',
        caffeineMg: 40,
      };
      const rows = async () =>
        (
          await sql<{ txid: string }[]>`
            SELECT xmin::text AS txid FROM caffeine_entries WHERE id = ${drink.id}`
        ).map(({ txid }) => Number(txid));
      // On a new connection, where the text of each query is sent, and not only what it was named.
      await renew();
      cutAt = at;
      const failed = await send('/api/caffeine-entries', drink);
      // Not a refusal, over which a device would drop the change.
      expect(failed.status, `${log} ${await failed.clone().text()}`).toBe(500);
      expect(away).toBe(true);
      const [txid] = await rows();
      expect(txid !== undefined).toBe(saved);

      // With nobody there, each request fails, and the server goes on.
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(server.exitCode, log).toBeNull();
      away = false;
      const again = await send('/api/caffeine-entries', drink);
      expect(again.ok, log).toBe(true);
      const answer = txidResponseSchema.parse(await again.json());
      if (saved) expect(answer).toEqual({ txid: null, appliedTxid: txid });
      expect(await rows()).toEqual([saved ? txid : answer.txid]);
      expect(server.exitCode, log).toBeNull();
    },
    60_000,
  );
});

describe.skipIf(!base)(
  'a write, when all connections are reset just before one of its queries',
  () => {
    const open = new Set<Socket>();
    let server: TestServer;
    let ada: TestAccount;
    /** How many more queries go out before the reset. There is none to come while it is null. */
    let left: number | null = null;

    /** Goes on where the package still takes them for open: a query then got an empty answer. */
    const reset = () =>
      new Promise<void>((resolve) => {
        const all = [...open].filter((socket) => !socket.destroyed);
        all.at(-1)!.once('error', () => resolve());
        const lost = Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' });
        for (const socket of all) socket.destroy(lost);
      });
    async function beforeQuery() {
      if (left === null || left-- > 0) return;
      left = null;
      await reset();
    }
    /** What Drizzle uses of a client or a transaction, with a stop before each query. */
    const stopping = <Client extends postgres.Sql | postgres.TransactionSql>(client: Client) => {
      const unsafe = (...args: Parameters<postgres.Sql['unsafe']>) => ({
        // biome-ignore lint/suspicious/noThenProperty: it stands in for the package's own query.
        then: (...on: Parameters<Promise<unknown>['then']>) =>
          beforeQuery()
            .then(() => client.unsafe(...args))
            .then(...on),
        values: () => beforeQuery().then(() => client.unsafe(...args).values()),
      });
      const begin = (run: (tx: unknown) => unknown) =>
        beforeQuery().then(() => (client as postgres.Sql).begin((tx) => run(stopping(tx))));
      const { options } = client as postgres.Sql;
      return { unsafe, begin, options } as unknown as Client;
    };

    beforeAll(async () => {
      const connectSocket = Socket.prototype.connect;
      vi.spyOn(Socket.prototype, 'connect').mockImplementation(function (this: Socket, ...args) {
        open.add(this);
        this.once('close', () => open.delete(this));
        return Reflect.apply(connectSocket, this, args) as Socket;
      });
      server = await startTestServer('reset');
      ada = await server.account('Europe/Berlin');
      const { session } = server.db as unknown as { session: { client: postgres.Sql } };
      session.client = stopping(session.client);
      // Each 500 is logged with where it came from.
      vi.spyOn(console, 'error').mockImplementation(() => {});
    }, 60_000);
    afterAll(async () => {
      vi.restoreAllMocks();
      // After a cut in a transaction, the package would wait without end for its connection to end.
      await server?.sql.end({ timeout: 5 });
      await server?.stop();
    }, 60_000);

    const drink = () => ({
      id: uuidv7(),
      source: 'preset',
      consumedAt: new Date(),
      label: 'Tea',
      caffeineMg: 40,
    });
    const add = (body: object) => server.request('caffeine-entries', { body, as: ada });

    it.each<[string, () => Promise<{ id: string; write: () => Promise<Response> }>]>([
      [
        'a new drink',
        async () => {
          const body = drink();
          return { id: body.id, write: () => add(body) };
        },
      ],
      [
        'an edit',
        async () => {
          const { id, ...rest } = drink();
          await expectTxid(add({ id, ...rest }), 201);
          const edit = { method: 'PATCH', body: { label: 'Mate' }, as: ada };
          return { id, write: () => server.request(`caffeine-entries/${id}`, edit) };
        },
      ],
    ])(
      'takes %s, or has the device send it again',
      async (_, prepare) => {
        const answers: number[] = [];
        for (let query = 0; ; query++) {
          const { id, write } = await prepare();
          left = query;
          let response = await write();
          if (left !== null) break;
          answers.push(response.status);
          if (response.status === 500) response = await write();
          const txid = await expectTxid(response, response.status === 201 ? 201 : 200);
          const rows =
            await server.sql`SELECT xmin::text AS txid FROM caffeine_entries WHERE id = ${id}`;
          expect(rows).toEqual([{ txid: String(txid) }]);
        }
        left = null;
        // Who is signed in, which bar is theirs and the start of the transaction are asked again.
        // Without an answer to one, the change was refused with 401 or 404, and a device drops it for
        // the latter. What was asked in the transaction fails with it, which is no refusal.
        const cut = answers.indexOf(500);
        expect(cut, answers.join()).toBeGreaterThan(2);
        expect(
          answers.slice(0, cut).every((status) => status < 300),
          answers.join(),
        ).toBe(true);
        expect(new Set(answers.slice(cut)), answers.join()).toEqual(new Set([500]));
      },
      60_000,
    );
  },
);
