import { expect, type Page, test } from './fixtures';
import {
  changeSettings,
  disconnect,
  expectAgreement,
  expectServer,
  moveBar,
  SYNC_TIMEOUT,
  settingsWrite,
  signUpAtBar,
  syncStatus,
  type TestAccount,
  watchWrites,
  zoneWrite,
} from './helpers';

// The server goes away and comes back while the device keeps its connection, as when the server or
// its proxy restarts: no `online` event ends the outbox's wait (docs/sync.md, "Up").

/** How often the outbox has tried the first change in it. */
const tries = (page: Page, account: TestAccount) =>
  page.evaluate(async (name) => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(name);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      const values = await new Promise<string[]>((resolve, reject) => {
        const queued = IDBKeyRange.bound('tx:', 'tx;');
        const request = database
          .transaction('transactions')
          .objectStore('transactions')
          .getAll(queued);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      return Math.max(0, ...values.map((value) => Number(JSON.parse(value).retryCount)));
    } finally {
      database.close();
    }
  }, `dial-outbox-${account.user.id}`);

test('changes are sent soon after the server is back, though it holds the shapes’ requests', async ({
  page,
  context,
  isMobile,
}) => {
  test.skip(isMobile, 'The outbox does not depend on the layout.');
  test.slow();
  const account = await signUpAtBar(page, 'Europe/Lisbon');
  await expectAgreement(page, account);

  // As in production, where a shape is answered only once it has new rows, or after 20 seconds.
  let release = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await context.route('**/api/shapes/**', async (route) => {
    await released;
    await route.fallback();
  });
  // Asked first, since it was added last.
  const reconnect = await disconnect(context);
  await moveBar(page, 'Asia/Tokyo');
  await changeSettings(page, { mode: 'guided' });
  await expect(syncStatus(page)).toHaveText('Offline · 2 unsaved');
  // By itself the outbox now waits another 16 seconds or more.
  await expect.poll(() => tries(page, account), { timeout: 60_000 }).toBe(5);

  const writes = watchWrites(context);
  await reconnect();
  // The shapes wait at most ten seconds between tries, and here each is refused at once.
  await expect.poll(() => writes.length, { timeout: 13_000, intervals: [50] }).toBeGreaterThan(0);
  release();
  await expect
    .poll(() => writes.map(({ what }) => what), { timeout: SYNC_TIMEOUT })
    .toEqual([zoneWrite('Asia/Tokyo'), settingsWrite({ mode: 'guided' })]);
  await expectServer(page, account, 'bars', { timeZone: 'Asia/Tokyo' });
  await expectServer(page, account, 'userSettings', { mode: 'guided' });
  await expect(syncStatus(page)).toHaveCount(0, { timeout: SYNC_TIMEOUT });
});
