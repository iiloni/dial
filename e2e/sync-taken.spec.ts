import { expect, type Page, test } from './fixtures';
import {
  APP_LOAD_TIMEOUT,
  BAR_SETTINGS,
  changeSettings,
  disconnect,
  expectAgreement,
  expectBarOf,
  expectServer,
  expectShown,
  expectStored,
  keptData,
  moveBar,
  SYNC_TIMEOUT,
  signOutAccount,
  signUpAtBar,
  syncStatus,
  type TestAccount,
  WRITES,
  watchWrites,
  zoneShown,
  zoneWrite,
} from './helpers';

// Changes the server has taken, and whose rows the device has not saved yet (`lib/takenWrites.ts`).

/** What the device keeps of them, by key. `put` adds some of its own. */
const takenOnDevice = (page: Page, account: TestAccount, put?: Record<string, string>) =>
  page.evaluate(
    ([name, put]) =>
      new Promise<Record<string, string>>((resolve, reject) => {
        const request = indexedDB.open(name);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const database = request.result;
          const transaction = database.transaction('transactions', 'readwrite');
          const store = transaction.objectStore('transactions');
          for (const [key, value] of Object.entries(put ?? {})) store.put(value, key);
          const keys = store.getAllKeys();
          const values = store.getAll();
          transaction.oncomplete = () => {
            database.close();
            const entries = keys.result.map((key, index) => [String(key), values.result[index]]);
            resolve(Object.fromEntries(entries.filter(([key]) => key.startsWith('taken:'))));
          };
        };
      }),
    [`dial-outbox-${account.user.id}`, put] as const,
  );
const takenCount = async (page: Page, account: TestAccount) =>
  Object.keys(await takenOnDevice(page, account)).length;

/** Closes every tab and opens the app again without a connection. */
async function reopenOffline(page: Page) {
  const context = page.context();
  const reconnect = await disconnect(context);
  const pages = context.pages();
  const reopened = await context.newPage();
  await Promise.all(pages.map((each) => each.close()));
  await reopened.goto(BAR_SETTINGS);
  return { page: reopened, reconnect };
}

/** The bar is on the device. From here on nothing streams, and the server takes writes. */
async function withoutStream(page: Page) {
  const account = await signUpAtBar(page);
  await expectAgreement(page, account);
  await expectStored(page, 'bars', [{ timeZone: 'UTC' }]);
  await expect.poll(() => takenCount(page, account)).toBe(0);
  await page.context().route('**/api/shapes/**', (route) => route.abort('connectionrefused'));
  return account;
}

test('a change the server took is shown after an offline restart, and not sent again', async ({
  page,
  context,
}) => {
  const account = await withoutStream(page);
  await moveBar(page, 'Asia/Seoul');
  await expect.poll(() => takenCount(page, account)).toBe(1);

  const reopened = await reopenOffline(page);
  await expectBarOf(reopened.page, account, 'Asia/Seoul');
  // The server has it: nothing waits to be sent.
  await expect(syncStatus(reopened.page)).toHaveText('Offline');
  const writes = watchWrites(context);
  await context.unroute('**/api/shapes/**');
  await reopened.reconnect();
  await expect.poll(() => takenCount(reopened.page, account), { timeout: SYNC_TIMEOUT }).toBe(0);
  await expectAgreement(reopened.page, account);
  await expect(zoneShown(reopened.page, 'Asia/Seoul')).toBeVisible();
  expect(writes).toEqual([]);
});

test('one that was never sent again does not undo a newer edit after a restart', async ({
  page,
  context,
}) => {
  const account = await withoutStream(page);
  await moveBar(page, 'Asia/Seoul');
  await expect.poll(() => takenCount(page, account)).toBe(1);
  const reopened = await context.newPage();
  await page.close();
  // Another device moves the bar while the app is closed.
  const moved = await reopened.request.patch('/api/bar', {
    headers: account.headers,
    data: { timeZone: 'Asia/Tokyo' },
  });
  expect(moved.ok()).toBe(true);

  const writes = watchWrites(context);
  await context.unroute('**/api/shapes/**');
  await reopened.goto(BAR_SETTINGS);
  await expectBarOf(reopened, account, 'Asia/Tokyo');
  await reopened.waitForTimeout(2000);
  expect(writes).toEqual([]);
  await expect(zoneShown(reopened, 'Asia/Tokyo')).toBeVisible();
  await expectAgreement(reopened, account);
});

test('one whose row streamed while a later change waited is shown after a restart too', async ({
  page,
  context,
}) => {
  const account = await signUpAtBar(page);
  await changeSettings(page, { caffeineDailyLimitMg: 300 });
  await expectAgreement(page, account);
  await expectStored(page, 'userSettings', [{ caffeineDailyLimitMg: 300 }]);
  await context.route('**/api/user-settings', (route) =>
    route.request().postData()?.includes('bedtime')
      ? route.abort('connectionrefused')
      : route.fallback(),
  );
  await changeSettings(page, { caffeineDailyLimitMg: 200 });
  await changeSettings(page, { bedtime: '21:00' });
  await expectServer(page, account, 'userSettings', { caffeineDailyLimitMg: 200 });
  // Long enough for the row to have come back: rows are not saved while a change waits.
  await page.waitForTimeout(3000);

  const reopened = await reopenOffline(page);
  await expectShown(reopened.page, 'userSettings', {
    caffeineDailyLimitMg: 200,
    bedtime: '21:00',
  });
});

test('one is kept under the next edit of its row made offline', async ({ page, context }) => {
  const account = await signUpAtBar(page);
  await changeSettings(page, { caffeineDailyLimitMg: 300 });
  await expectAgreement(page, account);
  await expectStored(page, 'userSettings', [{ caffeineDailyLimitMg: 300 }]);
  await context.route('**/api/shapes/**', (route) => route.abort('connectionrefused'));
  await changeSettings(page, { caffeineDailyLimitMg: 200 });
  await expect.poll(() => takenCount(page, account)).toBe(1);

  const reopened = await reopenOffline(page);
  await expectShown(reopened.page, 'userSettings', { caffeineDailyLimitMg: 200 });
  await changeSettings(reopened.page, { bedtime: '21:00' });
  const both = { caffeineDailyLimitMg: 200, bedtime: '21:00' };
  await expectShown(reopened.page, 'userSettings', both);
  await reopened.page.reload();
  await expectShown(reopened.page, 'userSettings', both);
  await context.unroute('**/api/shapes/**');
  await reopened.reconnect();
  await expectServer(reopened.page, account, 'userSettings', both);
  await expectAgreement(reopened.page, account);
});

test('one of a tab without the outbox is shown after a restart too', async ({ page, context }) => {
  const account = await withoutStream(page);
  const second = await context.newPage();
  await second.goto(BAR_SETTINGS);
  await expectBarOf(second, account);
  await moveBar(second, 'Asia/Seoul');
  await expect.poll(() => takenCount(page, account)).toBe(1);
  const reopened = await reopenOffline(page);
  await expectBarOf(reopened.page, account, 'Asia/Seoul');
});

test('one is not sent again when its tab closes and another takes over', async ({
  page,
  context,
}) => {
  const account = await withoutStream(page);
  const second = await context.newPage();
  await second.goto(BAR_SETTINGS);
  await expectBarOf(second, account);
  const writes = watchWrites(context);
  await moveBar(page, 'Asia/Seoul');
  await expect.poll(() => takenCount(page, account)).toBe(1);
  await page.close();
  await expect
    .poll(
      () =>
        second.evaluate(async () => {
          const { getSyncStatus } = await import(/* @vite-ignore */ '/src/lib/syncStatus.ts');
          return !getSyncStatus().sharedTab;
        }),
      { timeout: SYNC_TIMEOUT },
    )
    .toBe(true);
  // By then it would have sent what it found in the queue.
  await second.waitForTimeout(3000);
  expect(writes.map(({ what }) => what)).toEqual([zoneWrite('Asia/Seoul')]);
  await context.unroute('**/api/shapes/**');
  await expect(zoneShown(second, 'Asia/Seoul')).toBeVisible({ timeout: SYNC_TIMEOUT });
  await expectAgreement(second, account);
});

test('one left behind never covers a newer edit from another device', async ({ page, context }) => {
  const account = await withoutStream(page);
  await moveBar(page, 'Asia/Seoul');
  await expect.poll(() => takenCount(page, account)).toBe(1);
  const left = await takenOnDevice(page, account);
  await context.unroute('**/api/shapes/**');
  await expect.poll(() => takenCount(page, account), { timeout: SYNC_TIMEOUT }).toBe(0);
  // Another device's edit reaches this one, whose older build would not have forgotten its own.
  const edited = await page.request.patch('/api/bar', {
    headers: account.headers,
    data: { timeZone: 'Asia/Tokyo' },
  });
  expect(edited.ok()).toBe(true);
  await expect(zoneShown(page, 'Asia/Tokyo')).toBeVisible({ timeout: SYNC_TIMEOUT });
  await expectStored(page, 'bars', [{ timeZone: 'Asia/Tokyo' }]);
  await takenOnDevice(page, account, left);
  expect(await takenCount(page, account)).toBe(1);

  const reopened = await reopenOffline(page);
  await expectBarOf(reopened.page, account, 'Asia/Tokyo');
  await expect.poll(() => takenCount(reopened.page, account)).toBe(0);
});

test('a write cut off halfway is finished after a restart, not sent again from its start', async ({
  page,
  context,
}) => {
  const account = await signUpAtBar(page);
  await changeSettings(page, { caffeineDailyLimitMg: 300 });
  await expectAgreement(page, account);
  await expectStored(page, 'userSettings', [{ caffeineDailyLimitMg: 300 }]);
  // The server takes the first change of the write, and the second does not reach it.
  const reconnect = await disconnect(context, '**/api/user-settings');
  const dropped = page.waitForEvent('requestfailed', (request) => WRITES.test(request.url()));
  await page.evaluate(async () => {
    const { write } = await import(/* @vite-ignore */ '/src/lib/collections.ts');
    const { bars } = await import(/* @vite-ignore */ '/src/lib/synced/bars.ts');
    const { userSettings } = await import(/* @vite-ignore */ '/src/lib/synced/userSettings.ts');
    write(() => {
      bars.update([...bars.keys()][0], (bar: { timeZone: string }) => {
        bar.timeZone = 'Asia/Seoul';
      });
      userSettings.update([...userSettings.keys()][0], (row: { bedtime: string }) => {
        row.bedtime = '21:00';
      });
    });
  });
  await dropped;
  await expect.poll(() => takenCount(page, account)).toBe(1);
  const reopened = await context.newPage();
  await page.close();
  // Another device moves the bar again meanwhile.
  const moved = await reopened.request.patch('/api/bar', {
    headers: account.headers,
    data: { timeZone: 'Asia/Tokyo' },
  });
  expect(moved.ok()).toBe(true);

  await reconnect();
  const writes = watchWrites(context);
  await reopened.goto(BAR_SETTINGS);
  await expectServer(reopened, account, 'userSettings', { bedtime: '21:00' });
  await expect(syncStatus(reopened)).toHaveCount(0, { timeout: SYNC_TIMEOUT });
  await expect(zoneShown(reopened, 'Asia/Tokyo')).toBeVisible({ timeout: SYNC_TIMEOUT });
  expect(writes.map(({ what }) => what)).toEqual(['user-settings {"bedtime":"21:00"}']);
  await expectAgreement(reopened, account);
});

test('the app opens offline though the device’s database is silent, and shows one if it answers', async ({
  page,
  context,
}) => {
  const account = await withoutStream(page);
  await moveBar(page, 'Asia/Seoul');
  await expect.poll(() => takenCount(page, account)).toBe(1);
  // It opens, and then answers nothing it is asked until it is let go.
  await context.addInitScript(() => {
    const post = Worker.prototype.postMessage;
    const held: (() => void)[] = [];
    let isSilent = true;
    Worker.prototype.postMessage = function (this: Worker, message: { type?: string }) {
      if (isSilent && message.type === 'execute') held.push(() => post.call(this, message));
      else post.call(this, message);
    };
    Object.assign(window, {
      answer() {
        isSilent = false;
        for (const send of held.splice(0)) send();
      },
    });
  });
  const { page: reopened } = await reopenOffline(page);
  // Nothing of the account renders before this has loaded.
  await reopened.evaluate(async () => {
    await import(/* @vite-ignore */ '/src/lib/collections.ts');
  });
  await expect(reopened.getByRole('heading', { name: 'Time zone' })).toHaveCount(0);
  // Nothing was given up: this page or the next still has the change to show.
  expect(await takenCount(reopened, account)).toBe(1);
  await reopened.evaluate(() => (window as unknown as { answer: () => void }).answer());
  await expectBarOf(reopened, account, 'Asia/Seoul');
});

test('signing out deletes one, and does not call it unsent', async ({ page }) => {
  const account = await withoutStream(page);
  await moveBar(page, 'Asia/Seoul');
  await expect.poll(() => takenCount(page, account)).toBe(1);
  const unsent = await page.evaluate(async (id) => {
    const { countQueuedWrites } = await import(/* @vite-ignore */ '/src/lib/localStore.ts');
    return countQueuedWrites(id);
  }, account.user.id);
  expect(unsent).toBe(0);
  await signOutAccount(page, account);
  await expect(page.getByLabel('Email')).toBeVisible({ timeout: APP_LOAD_TIMEOUT });
  await expect.poll(() => keptData(page), { timeout: SYNC_TIMEOUT }).toEqual([]);
});
