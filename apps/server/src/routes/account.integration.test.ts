import { accountSessionsResponseSchema, versionInfoSchema } from '@dial/shared';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  startTestServer,
  type TestAccount,
  type TestServer,
  testPostgres,
} from '../testing/server';

const PASSWORD = 'password123';

// Run inside the worktree stack. Each suite migrates and drops its own empty database.
describe.skipIf(!testPostgres)('own account against Postgres', { timeout: 30_000 }, () => {
  let server: TestServer;
  let sql: TestServer['sql'];
  let admin: TestAccount;

  beforeAll(async () => {
    server = await startTestServer('account');
    sql = server.sql;
    admin = await server.account('UTC');
  }, 60_000);
  afterAll(async () => server?.stop());

  const emailOf = async (as: TestAccount) =>
    (await sql`SELECT email FROM "user" WHERE id=${as.id}`)[0]!.email as string;
  /** Another session of the same account, as another device has. */
  async function signIn(as: TestAccount, userAgent = '', password = PASSWORD) {
    const response = await server.request('auth/sign-in/email', {
      body: { email: await emailOf(as), password },
      headers: { 'User-Agent': userAgent },
    });
    return { response, as: { ...as, token: response.headers.get('set-auth-token')! } };
  }
  const sessions = async (as: TestAccount) => {
    const response = await server.request('account/sessions', { as });
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    return accountSessionsResponseSchema.strict().parse(await response.json()).sessions;
  };
  const isSignedIn = async (as: TestAccount) =>
    (await server.request('account/sessions', { as })).status === 200;
  const remove = (as: TestAccount, password: string) =>
    server.request('account', { method: 'DELETE', body: { password }, as });
  const exists = async (as: TestAccount) =>
    (await sql`SELECT id FROM "user" WHERE id=${as.id}`).length > 0;

  it('needs a session, and the protocol for all but the version', async () => {
    for (const [path, method, body] of [
      ['account/sessions', 'GET'],
      ['account/sessions', 'DELETE'],
      ['account/sessions/1', 'DELETE'],
      ['account', 'DELETE', { password: PASSWORD }],
      ['updates', 'GET'],
    ] as const)
      expect((await server.request(path, { method, body })).status, path).toBe(401);
    const headers = { 'X-Dial-Protocol': '999' };
    expect((await server.request('account/sessions', { as: admin, headers })).status).toBe(426);
    const version = await server.request('updates', { as: admin, headers });
    expect(versionInfoSchema.parse(await version.json())).toEqual({
      version: null,
      channel: 'dev',
    });
  });

  it('lists an account’s own sessions, without their tokens, and marks the one asking', async () => {
    const ada = await server.account('UTC');
    const phone = await signIn(ada, 'A phone');
    // One that has run out is not somewhere the account is signed in.
    const old = await signIn(ada, 'An old laptop');
    await sql`UPDATE session SET expires_at=now() WHERE user_agent='An old laptop'`;
    // Better Auth's own list answers only for a day.
    await sql`UPDATE session SET created_at=now()-interval '3 days' WHERE user_id=${ada.id}
      AND user_agent IS DISTINCT FROM 'A phone'`;
    expect(await sessions(ada)).toEqual([
      expect.objectContaining({ userAgent: 'A phone', current: false }),
      expect.objectContaining({ current: true }),
    ]);
    expect((await sessions(phone.as)).map(({ current }) => current)).toEqual([true, false]);
    expect(await isSignedIn(old.as)).toBe(false);
    const text = await (await server.request('account/sessions', { as: ada })).text();
    for (const { token } of await sql`SELECT token FROM session`) expect(text).not.toContain(token);
  });

  it('ends one session, or all the others, and only the account’s own', async () => {
    const [ada, bob] = [await server.account('UTC'), await server.account('UTC')];
    const [phone, tablet] = [await signIn(ada, 'Phone'), await signIn(ada, 'Tablet')];
    const listed = await sessions(ada);
    const idOf = (name: string) => listed.find(({ userAgent }) => userAgent === name)!.id;
    const end = (id: string, as: TestAccount) =>
      server.request(`account/sessions/${id}`, { method: 'DELETE', as });

    expect((await end(idOf('Phone'), bob)).status).toBe(200);
    expect(await isSignedIn(phone.as)).toBe(true);
    // The first answer can be lost, so the same request comes again.
    for (let sent = 0; sent < 2; sent++) expect((await end(idOf('Phone'), ada)).status).toBe(200);
    expect(await isSignedIn(phone.as)).toBe(false);
    expect(await isSignedIn(tablet.as)).toBe(true);
    const own = listed.find(({ current }) => current)!.id;
    expect((await end(own, ada)).status).toBe(409);

    const others = await server.request('account/sessions', { method: 'DELETE', as: ada });
    expect(others.status).toBe(200);
    expect(await isSignedIn(tablet.as)).toBe(false);
    expect(await isSignedIn(ada)).toBe(true);
    expect(await isSignedIn(bob)).toBe(true);
  });

  it('deletes an account and everything in it, and nobody else’s', async () => {
    const [ada, bob] = [await server.account('UTC'), await server.account('UTC')];
    const phone = await signIn(ada);
    for (const as of [ada, bob]) {
      await server.request('user-settings', { method: 'PATCH', body: { sound: false }, as });
      const [grinderId, coffeeId, bagId] = [uuidv7(), uuidv7(), uuidv7()];
      const scale = { scaleMin: 0, scaleMax: 40, scaleStep: 1 };
      const at = '2026-11-01T08:00:00.000Z';
      for (const [path, body] of [
        ['grinders', { id: grinderId, name: 'Encore', ...scale }],
        ['burr-zero-events', { id: uuidv7(), grinderId, eventType: 'adjust_zero', occurredAt: at }],
        ['brewers', { id: uuidv7(), name: 'V60', archetype: 'pour_over' }],
        ['coffees', { id: coffeeId, name: 'Kenya' }],
        ['bags', { id: bagId, coffeeId, initialWeightGrams: 250, currency: 'EUR' }],
        ['freeze-intervals', { id: uuidv7(), bagId, frozenAt: at, weightGrams: 100 }],
      ] as const)
        expect((await server.request(path, { body, as })).status, path).toBe(201);
    }
    const email = await emailOf(ada);
    expect((await remove(ada, PASSWORD)).status).toBe(200);
    for (const [table, column] of [
      ['user', 'id'],
      ['account', 'user_id'],
      ['session', 'user_id'],
      ['bar_members', 'user_id'],
      ['user_settings', 'user_id'],
    ] as const) {
      const rows = (id: string) => sql`SELECT * FROM ${sql(table)} WHERE ${sql(column)}=${id}`;
      expect(await rows(ada.id), table).toHaveLength(0);
      expect((await rows(bob.id)).length, table).toBeGreaterThan(0);
    }
    for (const table of [
      'grinders',
      'burr_zero_events',
      'brewers',
      'coffees',
      'bags',
      'freeze_intervals',
    ]) {
      const rows = (barId: string) => sql`SELECT id FROM ${sql(table)} WHERE bar_id=${barId}`;
      expect(await rows(ada.barId), table).toHaveLength(0);
      expect(await rows(bob.barId), table).toHaveLength(1);
    }
    expect(await sql`SELECT id FROM bars WHERE id=${ada.barId}`).toHaveLength(0);
    expect(await sql`SELECT id FROM bars WHERE id=${bob.barId}`).toHaveLength(1);
    expect(await isSignedIn(ada)).toBe(false);
    expect(await isSignedIn(phone.as)).toBe(false);
    const again = await server.request('auth/sign-in/email', {
      body: { email, password: PASSWORD },
    });
    expect(again.status).toBe(401);
  });

  it('refuses a wrong password, or none, and too many guesses', async () => {
    const ada = await server.account('UTC');
    for (const body of [undefined, {}, { password: '' }, { password: PASSWORD, userId: admin.id }])
      expect((await server.request('account', { method: 'DELETE', body, as: ada })).status).toBe(
        400,
      );
    for (let guess = 0; guess < 5; guess++)
      expect((await remove(ada, 'not-the-password')).status).toBe(403);
    // The right one has to wait too, or guessing would show which one it is.
    expect((await remove(ada, PASSWORD)).status).toBe(429);
    expect(await exists(ada)).toBe(true);
  });

  it('keeps the last admin, also when two go at once', async () => {
    const refused = await remove(admin, PASSWORD);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ error: expect.stringContaining('only admin') });
    expect(await exists(admin)).toBe(true);

    const second = await server.account('UTC');
    const promoted = await server.request(`admin/users/${second.id}/role`, {
      method: 'PATCH',
      body: { role: 'admin' },
      as: admin,
    });
    expect(promoted.status).toBe(200);
    const answers = await Promise.all([remove(admin, PASSWORD), remove(second, PASSWORD)]);
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(await sql`SELECT id FROM "user" WHERE role='admin'`).toHaveLength(1);
    if (!(await exists(admin))) admin = second;
  });

  it('does not take a password that an admin has just reset', async () => {
    const ada = await server.account('UTC');
    const { db } = await import('../db/client');
    const transaction = db.transaction.bind(db);
    // After the password was checked, and before the account goes.
    const spy = vi.spyOn(db, 'transaction').mockImplementationOnce(async (run) => {
      spy.mockRestore();
      const reset = await server.request(`admin/users/${ada.id}/reset-password`, {
        method: 'POST',
        as: admin,
      });
      expect(reset.status).toBe(200);
      return transaction(run);
    });
    expect((await remove(ada, PASSWORD)).status).toBe(403);
    expect(await exists(ada)).toBe(true);
  });
});
