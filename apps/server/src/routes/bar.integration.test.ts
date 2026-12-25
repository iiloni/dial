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
describe.skipIf(!testPostgres)('the bar against Postgres', { timeout: 30_000 }, () => {
  let server: TestServer;
  let sql: TestServer['sql'];
  let ada: TestAccount;
  let bob: TestAccount;

  const save = (as: TestAccount, body: unknown) =>
    server.request('bar', { method: 'PATCH', body, as });
  const row = async (as: TestAccount) =>
    (await sql`SELECT *, xmin::text FROM bars WHERE id=${as.barId}`)[0];

  beforeAll(async () => {
    server = await startTestServer('bar');
    sql = server.sql;
    ada = await server.account('Europe/Berlin');
    bob = await server.account('America/New_York');
  }, 60_000);
  afterAll(async () => server?.stop());

  it('moves the bar of whoever asks, and no other', async () => {
    const bobs = await row(bob);
    await expectTxid(save(ada, { timeZone: 'Asia/Tokyo' }));
    expect(await row(ada)).toMatchObject({ time_zone: 'Asia/Tokyo' });
    expect(await row(bob)).toEqual(bobs);
  });

  it('touches the row again when the same edit is sent again', async () => {
    await expectEditTouchesRow(
      () => save(ada, { timeZone: 'Asia/Kathmandu' }),
      () => row(ada),
    );
  });

  it('moves updated_at also when the clock is behind it', async () => {
    await sql`UPDATE bars SET updated_at = now() + interval '1 hour' WHERE id=${ada.barId}`;
    await expectEditTouchesRow(
      () => save(ada, { timeZone: 'UTC' }),
      () => row(ada),
    );
  });

  it('refuses what is not a time zone, or not the client’s to set', async () => {
    const before = await row(ada);
    for (const body of [
      {},
      { timeZone: null },
      { timeZone: 'Mars/Olympus' },
      { timeZone: '+02:00' },
      { timeZone: 'UTC', id: bob.barId },
      { timeZone: 'UTC', barId: bob.barId },
      { name: 'Corner bar' },
    ]) {
      expect((await save(ada, body)).status, JSON.stringify(body)).toBe(400);
    }
    expect(await row(ada)).toEqual(before);
  });
});
