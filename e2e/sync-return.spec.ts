import { readdirSync } from 'node:fs';
import { isProductionBuild } from './builds';
import { expect, type Page, type Request, test } from './fixtures';
import {
  APP_LOAD_TIMEOUT,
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
import { endOpenRequests } from './server-connection';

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

/** How many shapes a page streams: each collection is a file of its own. */
const SHAPES = readdirSync(new URL('../apps/web/src/lib/synced', import.meta.url)).filter(
  (file) => !file.endsWith('.test.ts'),
).length;

/**
 * Follows what a page asks for its shapes, from before it opens. The result waits until the server holds
 * a live request for each. A shape that is cut off before it has caught up asks without `live` anyway,
 * which is answered at once, so without this the test could pass by chance.
 */
function followShapes(page: Page) {
  const open = new Map<string, Request>();
  const shapeOf = (request: Request) => new URL(request.url()).pathname;
  page.on('request', (request) => {
    if (shapeOf(request).startsWith('/api/shapes/')) open.set(shapeOf(request), request);
  });
  const end = (request: Request) => {
    if (open.get(shapeOf(request)) === request) open.delete(shapeOf(request));
  };
  page.on('requestfinished', end);
  page.on('requestfailed', end);
  const held = () =>
    [...open.values()].filter((request) => new URL(request.url()).searchParams.has('live')).length;
  return () => expect.poll(held, { timeout: APP_LOAD_TIMEOUT }).toBe(SHAPES);
}

test('changes are sent soon after the database is back, though the server answered the check all along', async ({
  page,
  context,
  isMobile,
}) => {
  test.skip(isMobile, 'The outbox does not depend on the layout.');
  test.slow();
  let isAway = false;
  let checks = 0;
  let failures = 0;
  await context.route('**/api/**', (route) => {
    if (!isAway) return route.fallback();
    if (route.request().url().endsWith('/api/compatibility')) {
      checks += 1;
      return route.fallback();
    }
    failures += 1;
    return route.fulfill({ status: 500, json: { error: 'No database' } });
  });
  const shapesHeld = followShapes(page);
  const account = await signUpAtBar(page, 'Europe/Lisbon');
  await expectAgreement(page, account);
  // The development server's app has none held: it asks again every second.
  if (isProductionBuild) await shapesHeld();

  isAway = true;
  await endOpenRequests(context);
  await moveBar(page, 'Asia/Tokyo');
  await changeSettings(page, { mode: 'guided' });
  await expect(syncStatus(page)).toHaveText('Offline · 2 unsaved');
  // By itself the outbox now waits another 16 seconds or more.
  await expect.poll(() => tries(page, account), { timeout: 60_000 }).toBe(5);
  expect(checks).toBeGreaterThan(0);
  expect(failures).toBeGreaterThan(SHAPES);

  const writes = watchWrites(context);
  const backAt = Date.now();
  let firstSentAt = 0;
  context.on('request', () => {
    if (writes.length > 0) firstSentAt ||= Date.now();
  });
  isAway = false;
  // The shapes wait at most ten seconds between tries.
  await expect.poll(() => writes.length, { timeout: 13_000, intervals: [50] }).toBeGreaterThan(0);
  // For a run with `--reporter=json`.
  const seconds = ((firstSentAt - backAt) / 1000).toFixed(2);
  test.info().annotations.push({ type: 'seconds to the first change', description: seconds });
  await expect
    .poll(() => writes.map(({ what }) => what), { timeout: SYNC_TIMEOUT })
    .toEqual([zoneWrite('Asia/Tokyo'), settingsWrite({ mode: 'guided' })]);
  await expectServer(page, account, 'bars', { timeZone: 'Asia/Tokyo' });
  await expectServer(page, account, 'userSettings', { mode: 'guided' });
  await expect(syncStatus(page)).toHaveCount(0, { timeout: SYNC_TIMEOUT });
});
