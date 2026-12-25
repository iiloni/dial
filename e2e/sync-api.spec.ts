import { expect, test } from './fixtures';
import { createAccount, readShape, serverRows, sql, type TestAccount } from './helpers';

// What the server and the real Electric say together. `apps/server` covers the rest of the proxy.

/** Every route that edits a synced row, with an edit of it. A new one belongs here. */
const EDITS = [
  { path: 'bar', shape: 'bars', data: { timeZone: 'Asia/Seoul' } },
  { path: 'user-settings', shape: 'userSettings', data: { caffeineDailyLimitMg: 300 } },
] as const;

/**
 * Longer than Electric takes to stream a commit. Postgres can miss the wake-up for one, and then
 * it arrives with the next commit, or by itself after up to 20 s (docs/sync.md, "Known limits").
 * That is said rather than failed.
 */
const SOON_MS = 5_000;
const STREAM_TIMEOUT = 30_000;

for (const { path, shape, data } of EDITS)
  test(`PATCH /api/${path} streams its txid, and so does the same edit again @api`, async ({
    request,
  }) => {
    const account = await createAccount(request);
    const edit = async () => {
      const response = await request.patch(`/api/${path}`, { headers: account.headers, data });
      expect(response.ok()).toBeTruthy();
      const { txid } = await response.json();
      expect(txid).toEqual(expect.any(Number));
      return txid as number;
    };
    // The first makes the row where there is none, and a device waits for each of them.
    let { place } = await readShape(request, shape, account);
    const seen = new Set<number>();
    for (let sent = 0; sent < 3; sent++) {
      const txid = await edit();
      expect(seen).not.toContain(txid);
      const started = Date.now();
      await expect
        .poll(
          async () => {
            const read = await readShape(request, shape, account, place);
            place = read.place;
            for (const { headers } of read.messages)
              for (const streamed of headers.txids ?? []) seen.add(streamed);
            return seen.has(txid);
          },
          { message: `txid ${txid} streams`, timeout: STREAM_TIMEOUT, intervals: [50, 100, 250] },
        )
        .toBe(true);
      const took = Date.now() - started;
      if (took > SOON_MS) console.warn(`PATCH /api/${path} streamed only after ${took} ms`);
    }
    expect(await serverRows(request, account, shape)).toEqual([expect.objectContaining(data)]);
  });

test('an account streams only its own rows @api', async ({ request }) => {
  const ada = await createAccount(request, 'America/St_Johns');
  const bob = await createAccount(request, 'Pacific/Chatham');
  const limit = async ({ headers }: TestAccount, caffeineDailyLimitMg: number) =>
    expect(
      (
        await request.patch('/api/user-settings', { headers, data: { caffeineDailyLimitMg } })
      ).status(),
    ).toBe(200);
  await limit(ada, 1111);
  await limit(bob, 222);
  const adasBar = String((await serverRows(request, ada, 'bars'))[0]?.id);
  for (const shape of ['bars', 'userSettings'] as const) {
    const { place } = await readShape(request, shape, ada);
    expect(await serverRows(request, ada, shape)).toHaveLength(1);
    expect(await serverRows(request, bob, shape)).toHaveLength(1);
    for (const way of [
      '',
      'table=user',
      'where=true',
      `where=id='${adasBar}'`,
      `params[1]=${ada.user.id}`,
      `params=${JSON.stringify({ 1: ada.user.id })}`,
      'subset__where=true',
      'log=changes_only',
      'replica=full',
      `barId=${adasBar}&bar_id=${adasBar}&userId=${ada.user.id}&user_id=${ada.user.id}`,
    ]) {
      const response = await request.get(`/api/shapes/${shape}?offset=-1&${encodeURI(way)}`, {
        headers: { ...bob.headers, 'X-Bar-Id': adasBar, 'X-User-Id': ada.user.id },
      });
      expect(response.ok(), way).toBeTruthy();
      expect(response.headers()['cache-control'], way).toBe('no-store');
      const body = await response.text();
      for (const secret of [adasBar, ada.user.id, 'America/St_Johns', '1111'])
        expect(body, `${shape}?${way}`).not.toContain(secret);
    }
    // Another account's place in its log is not one in this account's.
    const { offset, handle } = place;
    const read = await request.get(
      `/api/shapes/${shape}?${new URLSearchParams({ offset, handle })}`,
      {
        headers: bob.headers,
      },
    );
    expect(read.status()).toBe(409);
    expect(await read.text()).not.toContain(ada.user.id);
  }
});

test('rows that one transaction changes in two collections stream with its one txid @api', async ({
  request,
}) => {
  const account = await createAccount(request);
  const { headers } = account;
  await request.patch('/api/user-settings', { headers, data: { bedtime: '21:00' } });
  const before = {
    bars: (await readShape(request, 'bars', account)).place,
    userSettings: (await readShape(request, 'userSettings', account)).place,
  };
  // As a brew that moves a grinder's baseline will. No route of the server does it yet.
  const txid = Number(
    await sql(
      `WITH moved AS (
         UPDATE bars SET time_zone = 'Asia/Seoul', updated_at = now()
         WHERE id IN (SELECT bar_id FROM bar_members WHERE user_id = '${account.user.id}')
         RETURNING 1
       ), touched AS (
         UPDATE user_settings SET updated_at = now()
         WHERE user_id = '${account.user.id}' RETURNING 1
       ) SELECT pg_current_xact_id()::xid FROM moved, touched`,
    ),
  );
  for (const shape of ['bars', 'userSettings'] as const)
    await expect
      .poll(
        async () => {
          const { messages } = await readShape(request, shape, account, before[shape]);
          return messages.flatMap(({ headers }) => headers.txids ?? []);
        },
        { message: shape, timeout: STREAM_TIMEOUT },
      )
      .toContain(txid);
});
