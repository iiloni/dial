import { expect, type Page, type Route, test } from './fixtures';
import {
  APP_LOAD_TIMEOUT,
  BAR_SETTINGS,
  changeSettings,
  disconnect,
  endSession,
  expectAgreement,
  expectBarOf,
  expectServer,
  expectShown,
  expectStored,
  moveBar,
  openSignedOut,
  SYNC_TIMEOUT,
  settingsWrite,
  signedOut,
  signUpAtBar,
  syncStatus,
  WRITES,
  watchWrites,
  zoneShown,
  zoneWrite,
} from './helpers';
import { endOpenRequests } from './server-connection';

async function openTab(page: Page) {
  const tab = await page.context().newPage();
  await tab.goto(BAR_SETTINGS);
  return tab;
}

test('a second tab sends straight away, and says so when it cannot', async ({ page, context }) => {
  const account = await signUpAtBar(page);
  const second = await openTab(page);
  await expectBarOf(second, account);
  await moveBar(second, 'Asia/Seoul');
  await expectServer(page, account, 'bars', { timeZone: 'Asia/Seoul' });
  await expect(zoneShown(page, 'Asia/Seoul')).toBeVisible();
  await expectStored(page, 'bars', [{ timeZone: 'Asia/Seoul' }]);

  const reconnect = await disconnect(context);
  await changeSettings(page, { caffeineDailyLimitMg: 300 });
  await expect(syncStatus(page)).toHaveText('Offline · 1 unsaved');
  await moveBar(second, 'Asia/Tokyo');
  // Undone, and said so: only the first tab queues.
  await expect(second.getByText('A change could not be saved')).toBeVisible();
  await expect(
    second.getByText('Dial is open in another tab, and only that tab can save changes offline.'),
  ).toBeVisible();
  await expect(zoneShown(second, 'Asia/Seoul')).toBeVisible();
  await expect(syncStatus(second)).toHaveText('Offline · use the other tab');
  // A reload does not change which tab queues, nor what it has queued.
  await second.reload();
  await expectBarOf(second, account, 'Asia/Seoul');
  await expect(syncStatus(page)).toHaveText('Offline · 1 unsaved');

  await reconnect();
  await expectServer(page, account, 'userSettings', { caffeineDailyLimitMg: 300 });
  await expectShown(second, 'userSettings', { caffeineDailyLimitMg: 300 });
  for (const tab of [page, second]) {
    await expect(syncStatus(tab)).toHaveCount(0);
    await expectAgreement(tab, account);
  }
});

test('a table that has waited long for the server syncs as soon as another gets through', async ({
  page,
}) => {
  // Waits between tries are random. At their longest, the one after the fifth failure is 16 seconds
  // in Electric's client and 10 in the app's own.
  await page.addInitScript(() => {
    Math.random = () => 0.999;
  });
  const account = await signUpAtBar(page);
  await expectBarOf(page, account);
  await expectStored(page, 'userSettings', [{}]);
  const refused = { bars: false, userSettings: false };
  let failures = 0;
  await page.route(/\/api\/shapes\/(bars|userSettings)\b/, async (route) => {
    const shape = route.request().url().includes('/shapes/bars') ? 'bars' : 'userSettings';
    if (!refused[shape]) return route.fallback();
    if (shape === 'bars') failures += 1;
    // One failed try is enough for the settings, which are away only for a moment.
    else refused.userSettings = false;
    await route.abort('connectionrefused');
  });
  refused.bars = true;
  await endOpenRequests(page);
  await expect.poll(() => failures, { timeout: SYNC_TIMEOUT }).toBe(5);
  refused.bars = false;
  const moved = await page.request.patch('/api/bar', {
    headers: account.headers,
    data: { timeZone: 'Asia/Seoul' },
  });
  expect(moved.ok()).toBeTruthy();
  refused.userSettings = true;
  await endOpenRequests(page);
  await expect.poll(() => refused.userSettings).toBe(false);
  const answered = page.waitForResponse((response) =>
    response.url().includes('/api/shapes/userSettings'),
  );
  // A production build gets its answer only once there is something new.
  const limited = await page.request.patch('/api/user-settings', {
    headers: account.headers,
    data: { caffeineDailyLimitMg: 200 },
  });
  expect(limited.ok()).toBeTruthy();
  await answered;
  await expect(zoneShown(page, 'Asia/Seoul')).toBeVisible();
});

test('the tab with the queue keeps it over a reload, though another is in line', async ({
  page,
  context,
}) => {
  const account = await signUpAtBar(page);
  const second = await openTab(page);
  await expectBarOf(second, account);
  await expectStored(page, 'bars', [{ timeZone: 'UTC' }]);
  const reconnect = await disconnect(context);
  await moveBar(page, 'Asia/Seoul');
  await expect(syncStatus(page)).toHaveText('Offline · 1 unsaved');

  await page.reload();
  await expectBarOf(page, account, 'Asia/Seoul');
  await changeSettings(page, { caffeineDailyLimitMg: 300 });
  await expect(syncStatus(page)).toHaveText('Offline · 2 unsaved');
  await expect(syncStatus(second)).toHaveText('Offline · use the other tab');

  await reconnect();
  await expectServer(page, account, 'userSettings', { caffeineDailyLimitMg: 300 });
  for (const tab of [page, second]) {
    await expect(syncStatus(tab)).toHaveCount(0, { timeout: SYNC_TIMEOUT });
    await expectAgreement(tab, account);
  }
});

/**
 * Waits until the tabs in line have heard that the one with the queue is gone, and no longer: none
 * has read what it left yet.
 */
const expectVacancy = (page: Page) =>
  expect
    .poll(() =>
      page.evaluate(async () => {
        const { held = [], pending = [] } = await navigator.locks.query();
        return [...held, ...pending].filter(({ name }) => name?.startsWith('dial-outbox-')).length;
      }),
    )
    .toBe(0);

for (const others of [0, 1])
  test(`a change made just after the tab with the queue closed goes after what it left, with ${others} more tabs in line`, async ({
    page,
    context,
  }) => {
    const account = await signUpAtBar(page);
    await expectBarOf(page, account);
    // Ahead of the one that makes the change.
    for (let other = 0; other < others; other++) await expectBarOf(await openTab(page), account);
    const second = await openTab(page);
    await expectBarOf(second, account);
    const reconnect = await disconnect(context, WRITES);
    await moveBar(page, 'Asia/Seoul');
    await expect(syncStatus(page)).toHaveText('Offline · 1 unsaved');
    await page.close();

    await expectVacancy(second);
    await moveBar(second, 'Asia/Tokyo');
    await expect(syncStatus(second)).toHaveText('Offline · 2 unsaved');
    await expect(zoneShown(second, 'Asia/Tokyo')).toBeVisible();

    const writes = watchWrites(context);
    await reconnect();
    await expect(syncStatus(second)).toHaveCount(0, { timeout: SYNC_TIMEOUT });
    expect(writes.map(({ what }) => what).slice(-2)).toEqual([
      zoneWrite('Asia/Seoul'),
      zoneWrite('Asia/Tokyo'),
    ]);
    await expectServer(second, account, 'bars', { timeZone: 'Asia/Tokyo' });
    await expectAgreement(second, account);
  });

for (const [what, reached] of [
  ['before its write reached the server', false],
  ['after its write reached the server', true],
] as const) {
  test(`the tab with the queue closing ${what} leaves it to the next, which sends it once`, async ({
    page,
    context,
  }) => {
    const account = await signUpAtBar(page);
    const second = await openTab(page);
    await expectBarOf(second, account);
    // The first request never gets its answer: its tab closes before that.
    let arrived = () => {};
    const sending = new Promise<void>((resolve) => {
      arrived = resolve;
    });
    let held: Route | undefined;
    await context.route(WRITES, async (route) => {
      if (held) return route.continue();
      held = route;
      if (reached) await route.fetch();
      arrived();
    });
    const writes = watchWrites(context);
    await changeSettings(page, { caffeineDailyLimitMg: 300 });
    await changeSettings(page, { caffeineDailyLimitMg: 200 });
    await moveBar(page, 'Asia/Seoul');
    await sending;
    await page.close();

    await expectServer(second, account, 'bars', { timeZone: 'Asia/Seoul' });
    await expect(syncStatus(second)).toHaveCount(0, { timeout: SYNC_TIMEOUT });
    expect(writes.map((write) => write.what)).toEqual([
      settingsWrite({ caffeineDailyLimitMg: 300 }),
      settingsWrite({ caffeineDailyLimitMg: 300 }),
      settingsWrite({ caffeineDailyLimitMg: 200 }),
      zoneWrite('Asia/Seoul'),
    ]);
    await expectAgreement(second, account);
    await expectShown(second, 'userSettings', { caffeineDailyLimitMg: 200 });
    // And it queues from now on.
    const reconnect = await disconnect(context, WRITES);
    await moveBar(second, 'Asia/Tokyo');
    await expect(syncStatus(second)).toHaveText('Offline · 1 unsaved');
    await reconnect();
    await expectServer(second, account, 'bars', { timeZone: 'Asia/Tokyo' });
  });
}

test('a tab closed right after the server’s answer sends nothing again, and the next shows it', async ({
  page,
  context,
}) => {
  const account = await signUpAtBar(page);
  await expectBarOf(page, account);
  await expectStored(page, 'bars', [{ timeZone: 'UTC' }]);
  const writes = watchWrites(context);
  const answered = page.waitForResponse('**/api/bar');
  await moveBar(page, 'Asia/Seoul');
  expect((await answered).ok()).toBe(true);
  await page.close();

  const next = await context.newPage();
  await next.goto(BAR_SETTINGS);
  await expectBarOf(next, account, 'Asia/Seoul');
  await expect(syncStatus(next)).toHaveCount(0);
  await expectAgreement(next, account);
  // The answer may have come before the page could note it down. Then the same change goes again,
  // which changes nothing; it never goes a third time.
  expect(new Set(writes.map(({ what }) => what))).toEqual(new Set([zoneWrite('Asia/Seoul')]));
  expect(writes.length).toBeLessThanOrEqual(2);
});

test('a second tab is offline no longer than it takes rows to arrive again', async ({
  page,
  context,
}) => {
  const account = await signUpAtBar(page);
  const second = await openTab(page);
  await expectBarOf(second, account);
  const reconnect = await disconnect(context);
  await moveBar(second, 'Asia/Seoul');
  await expect(syncStatus(second)).toHaveText('Offline · use the other tab');
  // Nothing is left to send here.
  await reconnect();
  await expect(syncStatus(second)).toHaveCount(0, { timeout: SYNC_TIMEOUT });
});

test('a tab goes on keeping rows after another closed before it had any', async ({
  page,
  context,
}) => {
  const account = await signUpAtBar(page);
  await expectBarOf(page, account);
  await expectStored(page, 'bars', [{ timeZone: 'UTC' }]);

  const second = await context.newPage();
  await second.route('**/api/shapes/**', (route) => route.abort('connectionrefused'));
  await second.goto(BAR_SETTINGS);
  await expectBarOf(second, account);
  // The first tab reads on meanwhile. A production build does so only once there is something new.
  const changed = await page.request.patch('/api/bar', {
    headers: account.headers,
    data: { timeZone: 'Asia/Tokyo' },
  });
  expect(changed.ok()).toBeTruthy();
  await expect(zoneShown(page, 'Asia/Tokyo')).toBeVisible();
  await second.waitForTimeout(3000);
  await second.close();
  const moved = await page.request.patch('/api/bar', {
    headers: account.headers,
    data: { timeZone: 'Asia/Seoul' },
  });
  expect(moved.ok()).toBeTruthy();
  await expect(zoneShown(page, 'Asia/Seoul')).toBeVisible();
  await expectStored(page, 'bars', [{ timeZone: 'Asia/Seoul' }]);

  await disconnect(context);
  await page.reload();
  await expectBarOf(page, account, 'Asia/Seoul');
});

test('tabs opened at once show the same rows, and keep them all', async ({ page, context }) => {
  const account = await signUpAtBar(page);
  await changeSettings(page, { caffeineDailyLimitMg: 300 });
  await expectAgreement(page, account);
  await expectStored(page, 'userSettings', [{ caffeineDailyLimitMg: 300 }]);
  await page.close();

  const tabs = await Promise.all([1, 2, 3].map(() => context.newPage()));
  await Promise.all(tabs.map((tab) => tab.goto(BAR_SETTINGS)));
  for (const tab of tabs) {
    await expectBarOf(tab, account);
    await expectShown(tab, 'userSettings', { caffeineDailyLimitMg: 300 });
  }
  // Each changes something else while the others stream, and the device ends up with it all.
  const changes = [{ bedtime: '21:00' }, { currency: 'EUR' }, { sound: false }];
  await Promise.all(tabs.map((tab, index) => changeSettings(tab, changes[index] ?? {})));
  const merged = { caffeineDailyLimitMg: 300, bedtime: '21:00', currency: 'EUR', sound: false };
  for (const tab of tabs) await expectShown(tab, 'userSettings', merged);
  const [tab, ...others] = tabs;
  if (!tab) throw new Error('No tab');
  await Promise.all(others.map((other) => other.close()));
  await expectStored(tab, 'userSettings', [merged]);
  await disconnect(context);
  await tab.reload();
  await expectShown(tab, 'userSettings', merged);
});

// Each tab reads on without anything new, as the development server's client does every second. A
// build's waits up to 20 seconds for its answer.
test('an offline reload shows a change that two tabs were saving at the same time', {
  tag: '@development',
}, async ({ page, context }) => {
  const shape = /\/api\/shapes\/bars\?/;
  // Tabs number their saves to the shared database, and a busy one learns of the other's too late.
  // Here neither hears of them at all.
  await context.addInitScript(() => {
    const post = BroadcastChannel.prototype.postMessage;
    BroadcastChannel.prototype.postMessage = function (message) {
      if (message?.payload?.type !== 'tx:committed') post.call(this, message);
    };
  });
  /** Holds a tab's reads of the bar until it is released. */
  async function hold(tab: Page) {
    let release = () => {};
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    let held = false;
    await tab.route(shape, async (route) => {
      held = true;
      await released;
      await route.fallback();
    });
    await expect.poll(() => held, { timeout: APP_LOAD_TIMEOUT }).toBe(true);
    return release;
  }
  function countReads(tab: Page) {
    let reads = 0;
    tab.on('response', (response) => {
      if (shape.test(response.url())) reads++;
    });
    return () => reads;
  }

  const account = await signUpAtBar(page);
  await expectAgreement(page, account);
  await expectStored(page, 'bars', [{ timeZone: 'UTC' }]);
  const second = await openTab(page);
  await expectBarOf(second, account);

  // The first tab reads on a few times, then both save the change of the second.
  const releaseSecond = await hold(second);
  const firstReads = countReads(page);
  await expect.poll(firstReads, { timeout: APP_LOAD_TIMEOUT }).toBeGreaterThan(3);
  await hold(page);
  await moveBar(second, 'Asia/Seoul');
  await expectServer(second, account, 'bars', { timeZone: 'Asia/Seoul' });
  const secondReads = countReads(second);
  releaseSecond();
  await expect.poll(secondReads, { timeout: APP_LOAD_TIMEOUT }).toBeGreaterThan(5);
  await second.close();

  // Offline, or the page would take a new snapshot and put the device's rows right.
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await disconnect(context);
  await page.reload();
  await expectBarOf(page, account, 'Asia/Seoul');
});

const withoutOpfs = () => {
  Object.defineProperty(StorageManager.prototype, 'getDirectory', { value: undefined });
};
const withoutIndexedDb = () => {
  Object.defineProperty(window, 'indexedDB', { value: undefined });
};
const withoutLocks = () => {
  // Deleted, not set: what is undefined still is `in` the navigator.
  delete (Navigator.prototype as { locks?: unknown }).locks;
};

test('a browser without OPFS shows what it can read, and keeps its unsent writes', async ({
  page,
  context,
}) => {
  await page.addInitScript(withoutOpfs);
  const account = await signUpAtBar(page, 'Europe/Lisbon');
  await expectBarOf(page, account);
  const reconnect = await disconnect(context, WRITES);
  await changeSettings(page, { caffeineDailyLimitMg: 300 });
  await moveBar(page, 'Asia/Seoul');
  await expect(syncStatus(page)).toHaveText('Offline · 2 unsaved');
  await page.reload();
  await expectBarOf(page, account, 'Asia/Seoul');
  await expectShown(page, 'userSettings', { caffeineDailyLimitMg: 300 });
  await expect(syncStatus(page)).toHaveText('Offline · 2 unsaved');
  await reconnect();
  await expectServer(page, account, 'bars', { timeZone: 'Asia/Seoul' });
  await expect(syncStatus(page)).toHaveCount(0);
  await expectAgreement(page, account);
});

test('a browser without Web Locks still queues in one tab at a time', async ({ page, context }) => {
  test.slow();
  // As a plain HTTP address other than localhost is.
  for (const script of [withoutOpfs, withoutLocks]) await page.addInitScript(script);
  const account = await signUpAtBar(page);
  await expectBarOf(page, account);
  const keepsQueue = () =>
    page.evaluate(async () => {
      const { getSyncStatus } = await import(/* @vite-ignore */ '/src/lib/syncStatus.ts');
      return !getSyncStatus().sharedTab;
    });
  await expect.poll(keepsQueue, { timeout: APP_LOAD_TIMEOUT }).toBe(true);

  const reconnect = await disconnect(context, WRITES);
  await moveBar(page, 'Asia/Seoul');
  await expect(syncStatus(page)).toHaveText('Offline · 1 unsaved');
  await page.reload();
  await expectBarOf(page, account, 'Asia/Seoul');
  await expect.poll(keepsQueue, { timeout: APP_LOAD_TIMEOUT }).toBe(true);
  await reconnect();
  await expectServer(page, account, 'bars', { timeZone: 'Asia/Seoul' });
  await expectAgreement(page, account);
});

test('a browser without IndexedDB warns before a page with unsent writes closes', async ({
  page,
  context,
}) => {
  await page.addInitScript(withoutIndexedDb);
  const account = await signUpAtBar(page);
  await expectBarOf(page, account);
  const reconnect = await disconnect(context, WRITES);
  await moveBar(page, 'Asia/Seoul');
  await expect(syncStatus(page)).toHaveText('Offline · 1 unsaved');
  // The browser asks only on a page its user has touched.
  await zoneShown(page, 'Asia/Seoul').click();
  const asked = page.waitForEvent('dialog');
  void page.close({ runBeforeUnload: true });
  const dialog = await asked;
  expect(dialog.type()).toBe('beforeunload');
  await dialog.dismiss();

  await reconnect();
  await expectServer(page, account, 'bars', { timeZone: 'Asia/Seoul' });
  await expect(syncStatus(page)).toHaveCount(0);
  // Nothing is left to warn about.
  let warned = false;
  page.on('dialog', async (again) => {
    warned = true;
    await again.accept();
  });
  await page.reload();
  await expectBarOf(page, account, 'Asia/Seoul');
  expect(warned).toBe(false);
});

test('a browser without IndexedDB asks before a new sign-in loses what it could not send', async ({
  page,
}) => {
  await page.addInitScript(withoutIndexedDb);
  const account = await signUpAtBar(page);
  await expectBarOf(page, account);
  await endSession(page.request, account);
  const notice = signedOut(page);
  await expect(notice).toBeVisible({ timeout: SYNC_TIMEOUT });
  await moveBar(page, 'Asia/Seoul');
  await expect(syncStatus(page)).toHaveText('Signed out · 1 unsaved');
  const answers = [false, true];
  const asked: string[] = [];
  page.on('dialog', async (dialog) => {
    asked.push(dialog.type());
    await (answers.shift() ? dialog.accept() : dialog.dismiss());
  });
  const more = await openSignedOut(page);
  const signInAgain = more.getByRole('button', { name: 'Sign in again' });
  await signInAgain.click();
  await expect(more).toContainText('Some changes are only on this page.');
  await expect(zoneShown(page, 'Asia/Seoul')).toBeVisible();
  await signInAgain.click();
  await expect(page).toHaveURL(/\/login\?redirect=/, { timeout: APP_LOAD_TIMEOUT });
  // Once each, and not by the browser as well.
  expect(asked).toEqual(['confirm', 'confirm']);
});
