import type { BrowserContext, Page } from './fixtures';
import { expect, test } from './fixtures';
import {
  APP_LOAD_TIMEOUT,
  BAR_SETTINGS,
  expectAgreement,
  expectBarOf,
  expectPageOf,
  expectServer,
  keptData,
  moveBar,
  newSession,
  queuedCount,
  SYNC_TIMEOUT,
  signIn,
  signOutAccount,
  signUpAtBar,
  syncStatus,
  type TestAccount,
  watchWrites,
  zoneShown,
  zoneWrite,
} from './helpers';

// A device whose storage is full or fails (`docs/sync.md`, "When the device cannot store how a try
// went"). `lib/collections.test.ts` has the cases that need no browser.

test.skip(({ isMobile }) => isMobile, 'What the device stores does not depend on the layout.');

/** What the outbox's storage refuses in every page of a browser, across reloads. */
type Refused = 'nothing' | 'removals' | 'everything';
const REFUSED = 'test-storage-refuses';

/** Has IndexedDB roll back what the outbox may not store or remove, as it does on a full device. */
const watchStorage = (context: BrowserContext) =>
  context.addInitScript((key) => {
    const refused = new WeakSet<IDBTransaction>();
    const { put, delete: remove } = IDBObjectStore.prototype;
    const { commit } = IDBTransaction.prototype;
    const note = (store: IDBObjectStore, removes: boolean) => {
      const refuses = localStorage.getItem(key);
      if (!store.transaction.db.name.startsWith('dial-outbox-')) return;
      if (refuses === 'everything' || (removes && refuses === 'removals'))
        refused.add(store.transaction);
    };
    IDBObjectStore.prototype.put = function (...args) {
      note(this, false);
      return put.apply(this, args);
    };
    IDBObjectStore.prototype.delete = function (...args) {
      note(this, true);
      return remove.apply(this, args);
    };
    IDBTransaction.prototype.commit = function () {
      if (refused.has(this)) this.abort();
      else commit.call(this);
    };
  }, REFUSED);
const refuse = (page: Page, what: Refused) =>
  page.evaluate(([key, what]) => localStorage.setItem(key, what), [REFUSED, what] as const);

/** The keys of the outbox's database: `tx:` for what is queued, `taken:` for what the server took. */
const keysStored = (page: Page, account: TestAccount) =>
  page.evaluate(
    (name) =>
      new Promise<string[]>((resolve, reject) => {
        const request = indexedDB.open(name);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const database = request.result;
          const keys = database
            .transaction('transactions')
            .objectStore('transactions')
            .getAllKeys();
          keys.onsuccess = () => {
            database.close();
            resolve(keys.result.map(String));
          };
        };
      }),
    `dial-outbox-${account.user.id}`,
  );
const queuedKeys = async (page: Page, account: TestAccount) =>
  (await keysStored(page, account)).filter((key) => key.startsWith('tx:'));

/** An account at its bar, with all of it on the device, and nothing left to send. */
async function open(page: Page, context: BrowserContext) {
  await watchStorage(context);
  const account = await signUpAtBar(page);
  await expectAgreement(page, account);
  await expect.poll(() => keysStored(page, account)).toEqual([]);
  return account;
}
const zones = (writes: { what: string }[]) =>
  writes.map(({ what }) => what).filter((what) => what.startsWith('bar '));
/** Another device moves the bar. */
async function moveElsewhere(page: Page, account: TestAccount, timeZone: string) {
  const moved = await page.request.patch('/api/bar', {
    headers: account.headers,
    data: { timeZone },
  });
  expect(moved.ok()).toBe(true);
}

test('changes that a device cannot remove are not unsent, and never go over a newer one', async ({
  page,
  context,
}) => {
  test.slow();
  const account = await open(page, context);
  const other = await context.newPage();
  await other.goto(BAR_SETTINGS);
  await expectBarOf(other, account);
  const writes = watchWrites(context);
  await refuse(page, 'removals');
  await moveBar(page, 'Asia/Tokyo');
  await moveBar(page, 'America/Lima');
  await expectServer(page, account, 'bars', { timeZone: 'America/Lima' });
  await expect(syncStatus(page)).toHaveCount(0, { timeout: SYNC_TIMEOUT });
  expect(await queuedKeys(page, account)).toHaveLength(2);
  for (const tab of [page, other]) await expect.poll(() => queuedCount(tab, account)).toBe(0);
  expect(zones(writes)).toEqual([zoneWrite('Asia/Tokyo'), zoneWrite('America/Lima')]);

  // The next page cannot tell that they are done. It sends both, and the newer one stands.
  await page.reload();
  await expect.poll(() => zones(writes).length, { timeout: SYNC_TIMEOUT }).toBe(4);
  expect(zones(writes).slice(2)).toEqual([zoneWrite('Asia/Tokyo'), zoneWrite('America/Lima')]);
  for (const tab of [page, other])
    await expect(zoneShown(tab, 'America/Lima')).toBeVisible({ timeout: SYNC_TIMEOUT });

  // They leave by themselves once they can, and what another device does after that stays.
  await refuse(page, 'nothing');
  await expect.poll(() => queuedKeys(page, account), { timeout: SYNC_TIMEOUT }).toEqual([]);
  await moveElsewhere(page, account, 'Europe/Paris');
  await page.reload();
  for (const tab of [page, other])
    await expect(zoneShown(tab, 'Europe/Paris')).toBeVisible({ timeout: SYNC_TIMEOUT });
  await expectAgreement(page, account);
  expect(zones(writes)).toHaveLength(4);
});

test('a change that fails on a full device is sent once it can be, and then the next', async ({
  page,
  context,
}) => {
  test.slow();
  const account = await open(page, context);
  let refusing = true;
  const tries: number[] = [];
  await page.route('**/api/bar', (route) => {
    if (route.request().method() === 'GET' || !refusing) return route.fallback();
    tries.push(Date.now());
    return route.abort('connectionreset');
  });
  await moveBar(page, 'Asia/Tokyo');
  await moveBar(page, 'America/Lima');
  await expect.poll(() => queuedKeys(page, account)).toHaveLength(2);
  await refuse(page, 'everything');
  await expect.poll(() => tries.length, { timeout: SYNC_TIMEOUT }).toBeGreaterThan(1);
  const from = tries.length;
  await page.waitForTimeout(10_000);
  // It goes on, and with longer and longer waits.
  expect(tries.length).toBeGreaterThan(from);
  expect(tries.length).toBeLessThanOrEqual(8);
  await expect(syncStatus(page)).toHaveText('Offline · 2 unsaved');

  const writes = watchWrites(context);
  refusing = false;
  // Nothing wakes the outbox here.
  await expectServer(page, account, 'bars', { timeZone: 'America/Lima' });
  expect(zones(writes)).toEqual([zoneWrite('Asia/Tokyo'), zoneWrite('America/Lima')]);
  await expect(syncStatus(page)).toHaveCount(0, { timeout: SYNC_TIMEOUT });
  await refuse(page, 'nothing');
  await expect.poll(() => queuedKeys(page, account), { timeout: SYNC_TIMEOUT }).toEqual([]);
  await expectAgreement(page, account);
  expect(zones(writes)).toHaveLength(2);
});

test('a sign-out with finished changes still stored asks about none, and none is sent after it', async ({
  page,
  context,
}) => {
  test.slow();
  const account = await open(page, context);
  const other = await context.newPage();
  await other.goto(BAR_SETTINGS);
  await expectBarOf(other, account);
  await refuse(page, 'removals');
  await moveBar(page, 'Asia/Tokyo');
  await expectServer(page, account, 'bars', { timeZone: 'Asia/Tokyo' });
  await expect(syncStatus(page)).toHaveCount(0, { timeout: SYNC_TIMEOUT });
  expect(await queuedKeys(page, account)).toHaveLength(1);
  const writes = watchWrites(context);
  // From the tab that has to be told by the other one that the change is done.
  await other.bringToFront();
  await signOutAccount(other, account);
  await refuse(other, 'nothing');
  await expect(other.getByLabel('Email')).toBeVisible({ timeout: APP_LOAD_TIMEOUT });
  await expect(page.getByLabel('Email')).toBeVisible({ timeout: APP_LOAD_TIMEOUT });
  await expect.poll(() => keptData(other), { timeout: SYNC_TIMEOUT }).toEqual([]);
  const again = await newSession(page.request, account);
  await moveElsewhere(page, again, 'Europe/Paris');
  await signIn(other, account);
  await expectPageOf(other, account);
  await expectBarOf(other, account, 'Europe/Paris');
  // Whatever was left would have been sent by now.
  await other.waitForTimeout(2000);
  await expectServer(other, again, 'bars', { timeZone: 'Europe/Paris' });
  expect(zones(writes)).toEqual([]);
});
