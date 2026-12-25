import { API_PROTOCOL_HEADER, API_PROTOCOL_VERSION } from '@dial/shared';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  expectTxid,
  startTestServer,
  type TestAccount,
  type TestServer,
  testPostgres,
} from '../testing/server';

// Run inside the worktree stack. Each suite migrates and drops its own empty database.
describe.skipIf(!testPostgres)('shapes against Postgres', { timeout: 30_000 }, () => {
  let server: TestServer;
  let sql: TestServer['sql'];
  let shapes: TestServer['shapes'];
  let ada: TestAccount;
  let bob: TestAccount;

  const request: TestServer['request'] = (path, options) => server.request(path, options);

  let addDemoCellar: typeof import('../db/demo').addDemoCellar;

  /** A row in every synced table, for an account. Add one for each new collection. */
  async function fill(as: TestAccount) {
    // The bar is made with the account.
    await expectTxid(request('user-settings', { method: 'PATCH', body: { sound: false }, as }));
    await server.db.transaction((tx) =>
      addDemoCellar(tx, { barId: as.barId, userId: as.id, zone: 'UTC', now: new Date() }),
    );
  }

  /** Answers for Electric and records what the server asked it. */
  function electric(body = '[]', status = 200) {
    const asked: URL[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      asked.push(new URL(String(input)));
      return new Response(body, {
        status,
        headers: {
          'cache-control': 'public, max-age=604800, s-maxage=3600',
          'electric-handle': 'handle',
          'content-encoding': 'gzip',
        },
      });
    });
    return asked;
  }

  beforeAll(async () => {
    server = await startTestServer('shapes');
    ({ sql, shapes } = server);
    ({ addDemoCellar } = await import('../db/demo'));
    ada = await server.account('Asia/Kathmandu');
    bob = await server.account('Pacific/Chatham');
    await fill(ada);
    await fill(bob);
  }, 60_000);
  afterEach(() => vi.restoreAllMocks());
  afterAll(() => server?.stop());

  it('select only the rows of the user’s own bar, or the user’s own', async () => {
    for (const [name, shape] of Object.entries(shapes)) {
      // A user's settings are their own, and in no bar. What they drink is their own too.
      const own = ['user_settings', 'caffeine_entries'].includes(shape.table);
      const key = own ? 'user_id' : shape.table === 'bars' ? 'id' : 'bar_id';
      for (const user of [ada, bob]) {
        const read = await sql.unsafe(`SELECT * FROM ${shape.table} WHERE ${shape.where}`, [
          user.id,
        ]);
        expect(read.length, name).toBeGreaterThan(0);
        expect(new Set(read.map((found) => found[key])), name).toEqual(
          new Set([own ? user.id : user.barId]),
        );
      }
      const none = await sql.unsafe(`SELECT * FROM ${shape.table} WHERE ${shape.where}`, [
        'nobody',
      ]);
      expect(none, name).toHaveLength(0);
    }
  });

  it('sync columns there are, with every key column, which Electric names rows by', async () => {
    for (const { table, columns } of Object.values(shapes)) {
      const key = await sql`SELECT a.attname FROM pg_index i
        JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=ANY(i.indkey)
        WHERE i.indrelid=${table}::regclass AND i.indisprimary`;
      expect(columns).toEqual(expect.arrayContaining(key.map(({ attname }) => attname)));
      await sql.unsafe(`SELECT ${columns.join(', ')} FROM ${table} LIMIT 0`);
    }
  });

  it('take nothing from the request but where to resume', async () => {
    const asked = electric();
    const hostile = new URLSearchParams({
      offset: '0_0',
      handle: 'other-handle',
      cursor: '1',
      live: 'true',
      table: 'session',
      columns: 'token',
      where: 'true',
      'params[1]': bob.id,
      params: JSON.stringify([bob.id]),
      subset__where: 'true',
      subset__params: '{}',
      replica: 'full',
      secret: 'guess',
      source_id: 'other',
      database_id: 'other',
    });
    const response = await request(`shapes/bars?${hostile}`, {
      as: ada,
      headers: { Cookie: bob.cookie, 'X-User-Id': bob.id },
    });
    expect(response.status).toBe(200);
    expect(asked).toHaveLength(1);
    expect(Object.fromEntries(asked[0]!.searchParams)).toEqual({
      offset: '0_0',
      handle: 'other-handle',
      cursor: '1',
      live: 'true',
      table: 'bars',
      columns: shapes.bars!.columns.join(','),
      where: shapes.bars!.where,
      'params[1]': ada.id,
      secret: 'electric-secret',
    });
  });

  it('pass on what the client needs', async () => {
    electric('[{"value":1}]');
    const response = await request('shapes/bars?offset=-1', { as: ada });
    expect(response.headers.get('vary')).toContain('authorization');
    expect(response.headers.get('electric-handle')).toBe('handle');
    expect(response.headers.get('content-encoding')).toBeNull();
    expect(await response.text()).toBe('[{"value":1}]');
  });

  // A browser that keeps one starts the next page from it, so old rows show as current.
  it('are kept by no cache, whatever the answer', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const path = 'shapes/bars?offset=-1';
    const kept = async (status: number, answer: Promise<Response>) => {
      const response = await answer;
      expect(response.status).toBe(status);
      expect(response.headers.get('cache-control'), String(status)).toBe('no-store');
    };
    for (const status of [200, 400, 409, 503]) {
      electric('[]', status);
      await kept(status, request(path, { as: ada }));
      await kept(status, request('shapes/bars?offset=5_0&handle=h&live=true', { as: ada }));
    }
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('fetch failed'));
    await kept(500, request(path, { as: ada }));
    await kept(401, request(path));
    await kept(404, request('shapes/nothing?offset=-1', { as: ada }));
    const outdated = { [API_PROTOCOL_HEADER]: String(API_PROTOCOL_VERSION + 1) };
    await kept(426, request(path, { as: ada, headers: outdated }));
  });

  it('reach Electric only for a session on this protocol, and for a shape there is', async () => {
    const asked = electric();
    const path = 'shapes/bars?offset=-1';
    expect((await request(path)).status).toBe(401);
    expect((await request(path, { headers: { Authorization: 'Bearer ' } })).status).toBe(401);
    const outdated = { [API_PROTOCOL_HEADER]: String(API_PROTOCOL_VERSION + 1) };
    expect((await request(path, { as: ada, headers: outdated })).status).toBe(426);
    // Tables that hold what no device may read, and names that every object has.
    for (const name of [
      'user',
      'session',
      'account',
      'invites',
      'bar_members',
      'user_settings',
      '__proto__',
      'constructor',
      '',
    ]) {
      expect((await request(`shapes/${name}?offset=-1`, { as: ada })).status, name).toBe(404);
    }
    for (const method of ['POST', 'PUT', 'DELETE']) {
      expect((await request(path, { as: ada, method })).status).toBe(404);
    }
    expect(asked).toHaveLength(0);
  });
});
