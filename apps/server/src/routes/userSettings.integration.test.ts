import { API_PROTOCOL_HEADER, SUPPORTED_API_PROTOCOLS } from '@dial/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  expectEditTouchesRow,
  expectTxid,
  startTestServer,
  type TestAccount,
  type TestServer,
  testPostgres,
} from '../testing/server';

// Run inside the worktree stack. Each suite migrates and drops its own empty database.
describe.skipIf(!testPostgres)('user settings against Postgres', { timeout: 30_000 }, () => {
  let server: TestServer;
  let sql: TestServer['sql'];
  let ada: TestAccount;
  let bob: TestAccount;

  const save = (as: TestAccount, body: unknown, headers?: Record<string, string>) =>
    server.request('user-settings', { method: 'PATCH', body, as, headers });
  const row = async (as: TestAccount) =>
    (await sql`SELECT *, xmin::text FROM user_settings WHERE user_id=${as.id}`)[0];

  beforeAll(async () => {
    server = await startTestServer('user_settings');
    sql = server.sql;
    ada = await server.account('UTC');
    bob = await server.account('UTC');
  }, 60_000);
  afterAll(async () => server?.stop());

  it('makes the row on the first write, with the defaults for the rest', async () => {
    expect(await row(ada)).toBeUndefined();
    const txid = await expectTxid(save(ada, { tempUnit: 'f' }));
    const stored = await row(ada);
    expect(stored).toMatchObject({
      user_id: ada.id,
      mode: null,
      temp_unit: 'f',
      currency: 'USD',
      caffeine_daily_limit_mg: 400,
      caffeine_half_life_hours: 5,
      bedtime: '22:30',
      bedtime_cutoff_mg: 50,
      caffeine_presets: null,
      sound: true,
    });
    expect(String(txid)).toBe(stored!.xmin);
  });

  it('lets the last write win per field', async () => {
    const presets = [
      { id: 'mate', label: 'Mate', caffeineMg: 85 },
      { id: 'latte', label: 'Latte', caffeineMg: 126 },
    ];
    await expectTxid(save(ada, { sound: false, mode: 'guided' }));
    await expectTxid(save(ada, { caffeinePresets: presets, caffeineHalfLifeHours: 5.55 }));
    await expectTxid(save(ada, { mode: 'streamlined', bedtime: '23:15' }));
    expect(await row(ada)).toMatchObject({
      mode: 'streamlined',
      temp_unit: 'f',
      caffeine_half_life_hours: 5.6,
      bedtime: '23:15',
      caffeine_presets: presets,
      sound: false,
    });
    await expectTxid(save(ada, { caffeinePresets: null }));
    // SQL's null, not JSON's: `caffeinePresets` is null on a device only for the first.
    expect(
      await sql`SELECT sound FROM user_settings
        WHERE user_id=${ada.id} AND caffeine_presets IS NULL`,
    ).toEqual([{ sound: false }]);
  });

  it('touches the row again when the same edit is sent again', async () => {
    const created = (await row(ada))!.created_at;
    await expectEditTouchesRow(
      () => save(ada, { sound: false }),
      () => row(ada),
    );
    expect((await row(ada))!.created_at).toEqual(created);
    // Also for the edit that makes the row.
    const eve = await server.account('UTC');
    await expectEditTouchesRow(
      () => save(eve, { sound: true }),
      () => row(eve),
    );
  });

  it('writes only the user’s own row, whatever the request says', async () => {
    await expectTxid(save(bob, { currency: 'EUR' }));
    const adas = await row(ada);
    const claims: Record<string, string>[] = [{ 'X-User-Id': ada.id }, { Cookie: ada.cookie }];
    for (const headers of claims) {
      await expectTxid(save(bob, { sound: true }, headers));
    }
    const named = await server.request(`user-settings?userId=${ada.id}`, {
      method: 'PATCH',
      body: { currency: 'GBP' },
      as: bob,
    });
    expect(named.status).toBe(200);
    expect(await row(ada)).toEqual(adas);
    expect(await row(bob)).toMatchObject({ sound: true, currency: 'GBP' });
  });

  it('refuses what is not a setting, and anyone without a session or the protocol', async () => {
    const before = await sql`SELECT *, xmin::text FROM user_settings ORDER BY user_id`;
    for (const body of [
      {},
      { mode: null },
      { currency: 'euro' },
      { userId: bob.id },
      { sound: false, userId: bob.id },
      { theme: 'dark' },
      { bedtime: '25:00' },
    ]) {
      expect((await save(ada, body)).status, JSON.stringify(body)).toBe(400);
    }
    const anyone = { method: 'PATCH', body: { sound: true } };
    expect((await server.request('user-settings', anyone)).status).toBe(401);
    const headers = { Authorization: 'Bearer nothing' };
    expect((await server.request('user-settings', { ...anyone, headers })).status).toBe(401);
    const newer = { [API_PROTOCOL_HEADER]: String(SUPPORTED_API_PROTOCOLS.max + 1) };
    expect((await save(ada, { sound: true }, newer)).status).toBe(426);
    for (const method of ['GET', 'POST', 'PUT', 'DELETE']) {
      expect((await server.request('user-settings', { method, as: ada })).status, method).toBe(404);
    }
    expect(await sql`SELECT *, xmin::text FROM user_settings ORDER BY user_id`).toEqual(before);
  });

  it('goes with its user, and only theirs', async () => {
    const leaving = await server.account('UTC');
    await expectTxid(save(leaving, { sound: false }));
    expect(await row(leaving)).toBeDefined();
    await sql`DELETE FROM "user" WHERE id=${leaving.id}`;
    expect(await row(leaving)).toBeUndefined();
    expect(await row(ada)).toBeDefined();
    expect(await row(bob)).toBeDefined();
  });
});
