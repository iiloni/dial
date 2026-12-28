import { API_PROTOCOL_HEADER, API_PROTOCOL_VERSION } from '../packages/shared/src/protocol.ts';
import { DUO, DUO_BETWEEN } from './devices';
import { expect, type Page, test } from './fixtures';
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
  keepWorkingOffline,
  moveBar,
  newSession,
  openSignedOut,
  SYNC_TIMEOUT,
  settingsWrite,
  shownRows,
  signedOut,
  signIn,
  signUpAtBar,
  sql,
  syncStatus,
  type TestAccount,
  WRITES,
  watchWrites,
  zoneShown,
  zoneWrite,
} from './helpers';
import { endOpenRequests } from './server-connection';
import { resizeTo } from './sizes';

// The device's zone, which the page offers for a bar that is in another one.
test.use({ timezoneId: 'America/New_York' });

/** What a device believes and sends does not depend on the layout. */
const NOT_LAYOUT = 'Requests do not depend on the layout.';

/** Records every zone the page shows from now on, however briefly. */
async function recordZones(page: Page) {
  await page.evaluate(() => {
    const seen: string[] = [];
    const look = () => {
      const zone = document.body.innerText.match(/Time zone\s+(\S+)/)?.[1] ?? 'none';
      if (zone !== seen.at(-1)) seen.push(zone);
    };
    look();
    const options = { childList: true, subtree: true, characterData: true };
    new MutationObserver(look).observe(document.body, options);
    Object.assign(window, { seenZones: seen });
  });
  return () => page.evaluate(() => (window as unknown as { seenZones: string[] }).seenZones);
}

test('what was synced is read offline, and what is changed there arrives once', async ({
  page,
  context,
}) => {
  const account = await signUpAtBar(page, 'Europe/Lisbon');
  await changeSettings(page, { caffeineDailyLimitMg: 300 });
  await expectAgreement(page, account);
  await expect(syncStatus(page)).toHaveCount(0);
  await expectStored(page, 'bars', [{ timeZone: 'Europe/Lisbon' }]);
  await expectStored(page, 'userSettings', [{ caffeineDailyLimitMg: 300 }]);

  const reconnect = await disconnect(context);
  await page.reload();
  await expectBarOf(page, account);
  await expectShown(page, 'userSettings', { caffeineDailyLimitMg: 300 });

  await page.getByRole('button', { name: 'Use America/New York' }).click();
  await expect(zoneShown(page, 'America/New_York')).toBeVisible();
  await expect(syncStatus(page)).toHaveText('Offline · 1 unsaved');
  await changeSettings(page, { bedtime: '21:00' });
  await expect(syncStatus(page)).toHaveText('Offline · 2 unsaved');
  // The queue is on the device, not in the page.
  await page.reload();
  await expectBarOf(page, account, 'America/New_York');
  await expectShown(page, 'userSettings', { caffeineDailyLimitMg: 300, bedtime: '21:00' });
  await expect(syncStatus(page)).toHaveText('Offline · 2 unsaved');

  await reconnect();
  await expectServer(page, account, 'bars', { timeZone: 'America/New_York' });
  await expectServer(page, account, 'userSettings', {
    caffeineDailyLimitMg: 300,
    bedtime: '21:00',
  });
  await expect(syncStatus(page)).toHaveCount(0);
  await expectAgreement(page, account);
  const writes = watchWrites(context);
  await page.reload();
  await expectBarOf(page, account, 'America/New_York');
  await expectAgreement(page, account);
  expect(writes).toEqual([]);
});

test('a change is the device’s to keep before it is on screen', async ({ page, context }) => {
  const account = await signUpAtBar(page);
  await expectBarOf(page, account);
  await expectStored(page, 'bars', [{ timeZone: 'UTC' }]);
  const reconnect = await disconnect(context);
  // A page killed right after this has nothing left to do.
  const asked = await page.evaluate(async () => {
    const { bars } = await import(/* @vite-ignore */ '/src/lib/synced/bars.ts');
    const { setBarTimeZone } = await import(/* @vite-ignore */ '/src/lib/bars.ts');
    const put = IDBObjectStore.prototype.put;
    let puts = 0;
    IDBObjectStore.prototype.put = function (...values) {
      puts += 1;
      return put.apply(this, values);
    };
    setBarTimeZone([...bars.keys()][0], 'Asia/Seoul');
    return { puts, shown: document.body.innerText.includes('Asia/Seoul') };
  });
  expect(asked).toEqual({ puts: 1, shown: false });
  await page.close();

  const next = await context.newPage();
  await next.goto(BAR_SETTINGS);
  await expectBarOf(next, account, 'Asia/Seoul');
  await reconnect();
  await expectServer(next, account, 'bars', { timeZone: 'Asia/Seoul' });
});

for (const [read, method] of [
  ['notes a failed try', 'get'],
  ['is counted for a sign-out', 'count'],
] as const)
  test(`a change made as the outbox ${read} is kept over a reload, however busy the page is`, async ({
    page,
    context,
    isMobile,
  }) => {
    test.skip(isMobile, NOT_LAYOUT);
    const account = await signUpAtBar(page);
    await expectBarOf(page, account);
    await expectStored(page, 'bars', [{ timeZone: 'UTC' }]);
    await disconnect(context);
    await page.evaluate(
      async ({ method, userId }) => {
        const { bars } = await import(/* @vite-ignore */ '/src/lib/synced/bars.ts');
        const { setBarTimeZone } = await import(/* @vite-ignore */ '/src/lib/bars.ts');
        const { updateUserSettings } = await import(/* @vite-ignore */ '/src/lib/userSettings.ts');
        const { countQueuedWrites } = await import(/* @vite-ignore */ '/src/lib/localStore.ts');
        /** From here on the page hears late from the browser, as one that draws a lot does. */
        const stayBusy = () => {
          const { port1, port2 } = new MessageChannel();
          port1.onmessage = () => {
            const end = performance.now() + 40;
            while (performance.now() < end);
            port2.postMessage(null);
          };
          port2.postMessage(null);
        };
        const store = IDBObjectStore.prototype;
        const ask = store[method] as (...args: unknown[]) => IDBRequest;
        const changed = new Promise<void>((resolve) => {
          Object.assign(store, {
            [method](this: IDBObjectStore, ...args: unknown[]) {
              Object.assign(store, { [method]: ask });
              // As soon as the app has asked, and before it can hear the answer.
              queueMicrotask(() => {
                setBarTimeZone([...bars.keys()][0], 'Asia/Seoul');
                stayBusy();
                resolve();
              });
              return ask.apply(this, args);
            },
          });
        });
        // Sent at once, which fails.
        if (method === 'get') updateUserSettings({ bedtime: '21:00' });
        else void countQueuedWrites(userId);
        await changed;
      },
      { method, userId: account.user.id },
    );
    await page.reload();
    await expectBarOf(page, account, 'Asia/Seoul');
  });

test('changes made offline arrive in the order they were made', async ({ page, context }) => {
  const account = await signUpAtBar(page);
  await expectBarOf(page, account);
  await expectStored(page, 'bars', [{ timeZone: 'UTC' }]);
  const reconnect = await disconnect(context);
  await changeSettings(page, { caffeineDailyLimitMg: 300 });
  await moveBar(page, 'Asia/Seoul');
  await changeSettings(page, { caffeineDailyLimitMg: 200 });
  await moveBar(page, 'Asia/Tokyo');
  await changeSettings(page, { bedtime: '21:00' });
  await expect(syncStatus(page)).toHaveText('Offline · 5 unsaved');
  await page.reload();
  await expectBarOf(page, account, 'Asia/Tokyo');
  await expectShown(page, 'userSettings', { caffeineDailyLimitMg: 200, bedtime: '21:00' });

  const writes = watchWrites(context);
  await reconnect();
  await expectServer(page, account, 'userSettings', { bedtime: '21:00' });
  await expect(syncStatus(page)).toHaveCount(0);
  await expectAgreement(page, account);
  const order = writes.map(({ what }) => what);
  // The first may have been tried once more while it was cut off.
  const first = settingsWrite({ caffeineDailyLimitMg: 300 });
  expect(order.slice(order.lastIndexOf(first))).toEqual([
    first,
    zoneWrite('Asia/Seoul'),
    settingsWrite({ caffeineDailyLimitMg: 200 }),
    zoneWrite('Asia/Tokyo'),
    settingsWrite({ bedtime: '21:00' }),
  ]);
});

test('a phone that folds goes on syncing, with what it had queued', async ({ page, context }) => {
  test.skip(!!test.info().project.use.isMobile, 'Sets its own sizes, so once is enough');
  await page.setViewportSize(DUO.folded);
  const account = await signUpAtBar(page);
  await changeSettings(page, { caffeineDailyLimitMg: 300 });
  await expectAgreement(page, account);
  const started: string[] = [];
  page.on('request', (request) => {
    const { pathname, searchParams } = new URL(request.url());
    // From the start of a shape, or for its account's outbox and database once more.
    if (pathname.startsWith('/api/shapes/') && !searchParams.get('handle')) started.push(pathname);
  });
  const held = () =>
    page.evaluate(async () => {
      const { held = [] } = await navigator.locks.query();
      // Not that of a save, which is over in a moment.
      return held.map(({ name = '' }) => name).filter((name) => !name.endsWith(':save'));
    });
  // A page that starts holds one more until all its collections have started, and never again.
  await expect
    .poll(async () => (await held()).filter((name) => name.endsWith(':start')))
    .toEqual([]);
  const holds = await held();
  expect(holds.filter((name) => name.startsWith('dial-outbox-'))).toHaveLength(1);
  const reconnect = await disconnect(context, WRITES);
  await moveBar(page, 'Asia/Seoul');
  await expect(syncStatus(page)).toHaveText('Offline · 1 unsaved');
  await page.getByRole('button', { name: 'Offline · 1 unsaved' }).click();
  const more = page.getByRole('dialog', { name: 'Offline' });
  await expect(more).toBeVisible();

  // As a fold reports it, with a size between the poses.
  for (const size of [DUO_BETWEEN, DUO.unfolded, DUO.unfoldedSideways, DUO_BETWEEN, DUO.folded]) {
    await resizeTo(page, size);
    await expect(zoneShown(page, 'Asia/Seoul')).toBeVisible();
    await expect(syncStatus(page)).toHaveText('Offline · 1 unsaved');
    await expect(more).toBeInViewport({ ratio: 0.99 });
  }
  expect((await held()).sort()).toEqual(holds.sort());
  expect(started).toEqual([]);

  const writes = watchWrites(context);
  await reconnect();
  await expectServer(page, account, 'bars', { timeZone: 'Asia/Seoul' });
  await expect(syncStatus(page)).toHaveCount(0);
  expect(new Set(writes.map(({ what }) => what))).toEqual(new Set([zoneWrite('Asia/Seoul')]));
  await expectAgreement(page, account);
});

test('a write whose answer was lost is sent again, and lands once', async ({ page, context }) => {
  const account = await signUpAtBar(page);
  await expectBarOf(page, account);
  const writes = watchWrites(context);
  // Each write reaches the server, which commits it, and its first answer never comes back.
  const lost = new Set<string>();
  await context.route(WRITES, async (route) => {
    const what = route.request().url() + route.request().postData();
    if (lost.has(what)) return route.fallback();
    lost.add(what);
    await route.fetch();
    await route.abort('connectionreset');
  });
  await changeSettings(page, { caffeineDailyLimitMg: 300 });
  await moveBar(page, 'Asia/Seoul');
  await changeSettings(page, { caffeineDailyLimitMg: 200 });
  await expectServer(page, account, 'userSettings', { caffeineDailyLimitMg: 200 });
  await expect(syncStatus(page)).toHaveCount(0);
  const order = [
    settingsWrite({ caffeineDailyLimitMg: 300 }),
    zoneWrite('Asia/Seoul'),
    settingsWrite({ caffeineDailyLimitMg: 200 }),
  ];
  expect(writes.map(({ what }) => what)).toEqual(order.flatMap((what) => [what, what]));
  await expect(zoneShown(page, 'Asia/Seoul')).toBeVisible();
  await expectAgreement(page, account);
});

test('a write the server refuses is reported and undone, without holding up the rest', async ({
  page,
  context,
}) => {
  const account = await signUpAtBar(page);
  await changeSettings(page, { caffeineDailyLimitMg: 300 });
  await expectAgreement(page, account);
  await expectStored(page, 'userSettings', [{ caffeineDailyLimitMg: 300 }]);
  // The limit gets its answer, and the rest waits for a connection.
  const reconnect = await disconnect(context, WRITES);
  await context.route('**/api/user-settings', (route) =>
    route.request().postData()?.includes('caffeineDailyLimitMg')
      ? route.fulfill({
          status: 400,
          headers: { [API_PROTOCOL_HEADER]: '1' },
          json: { error: 'Refused' },
        })
      : route.fallback(),
  );
  await changeSettings(page, { caffeineDailyLimitMg: 100 });
  await changeSettings(page, { bedtime: '21:00' });
  await moveBar(page, 'Asia/Seoul');

  await expect(page.getByText('A change could not be saved')).toBeVisible({
    timeout: SYNC_TIMEOUT,
  });
  await expect(page.getByText('The server turned it down.')).toBeVisible();
  const isUndone = async () => {
    await expect(syncStatus(page)).toHaveText('Offline · 2 unsaved');
    await expectShown(page, 'userSettings', { caffeineDailyLimitMg: 300, bedtime: '21:00' });
  };
  await isUndone();
  await page.reload();
  await expectBarOf(page, account, 'Asia/Seoul');
  await isUndone();

  await reconnect();
  await expectServer(page, account, 'bars', { timeZone: 'Asia/Seoul' });
  await expectServer(page, account, 'userSettings', {
    caffeineDailyLimitMg: 300,
    bedtime: '21:00',
  });
  await expect(syncStatus(page)).toHaveCount(0);
  await expectAgreement(page, account);
});

test('a connection that drops under an open page resumes without a reload', async ({
  page,
  context,
}) => {
  const account = await signUpAtBar(page);
  // The development server has no service worker to load a page's code offline, so all that is
  // used below is loaded first.
  await moveBar(page, 'Asia/Tokyo');
  await changeSettings(page, { caffeineDailyLimitMg: 200 });
  await expectAgreement(page, account);
  await context.setOffline(true);
  await endOpenRequests(context);
  await expect(syncStatus(page)).toHaveText('Offline');
  await moveBar(page, 'Asia/Seoul');
  await changeSettings(page, { caffeineDailyLimitMg: 300 });
  await expect(syncStatus(page)).toHaveText('Offline · 2 unsaved');
  await context.setOffline(false);
  await expectServer(page, account, 'bars', { timeZone: 'Asia/Seoul' });
  await expectServer(page, account, 'userSettings', { caffeineDailyLimitMg: 300 });
  await expect(syncStatus(page)).toHaveCount(0);
  await expectAgreement(page, account);
});

const fromAnotherDevice = async (page: Page, account: TestAccount, path: string, data: object) => {
  const { headers } = account;
  const edited = await page.request.patch(`/api/${path}`, { headers, data });
  expect(edited.ok()).toBeTruthy();
};

test('rows keep arriving after something else answered for the server', async ({ page }) => {
  const account = await signUpAtBar(page);
  await expectBarOf(page, account);
  let answered = 0;
  // What a proxy in front of it says during a deploy, and then a captive portal.
  await page.route('**/api/shapes/**', async (route) => {
    answered += 1;
    if (answered % 2) await route.fulfill({ status: 403, body: 'Forbidden' });
    else await route.fulfill({ contentType: 'text/html', body: '<html>Sign in</html>' });
  });
  await endOpenRequests(page);
  await expect.poll(() => answered, { timeout: SYNC_TIMEOUT }).toBeGreaterThan(5);
  await page.unroute('**/api/shapes/**');
  await fromAnotherDevice(page, account, 'bar', { timeZone: 'Asia/Seoul' });
  await expect(zoneShown(page, 'Asia/Seoul')).toBeVisible({ timeout: SYNC_TIMEOUT });
  await expectAgreement(page, account);
});

test('an edit stays on screen for as long as its row takes to stream back', async ({
  page,
  context,
  isMobile,
}) => {
  test.skip(isMobile, NOT_LAYOUT);
  // Longer than the device waits for the row before it goes on to the next write (30 s).
  const LATE_MS = 35_000;
  test.setTimeout(LATE_MS + 90_000);
  const account = await signUpAtBar(page);
  await expectBarOf(page, account);
  let connected = false;
  await context.route('**/api/shapes/**', (route) =>
    connected ? route.fallback() : route.abort('connectionrefused'),
  );
  await endOpenRequests(context);
  const zones = await recordZones(page);
  const taken = page.waitForResponse('**/api/bar');
  await moveBar(page, 'Asia/Seoul');
  expect((await taken).ok()).toBe(true);
  await page.waitForTimeout(LATE_MS);
  // Another device has changed it since, which is the newer edit.
  await fromAnotherDevice(page, account, 'bar', { timeZone: 'Asia/Tokyo' });
  connected = true;
  await expect(zoneShown(page, 'Asia/Tokyo')).toBeVisible({ timeout: SYNC_TIMEOUT });
  expect(await zones()).toEqual(['UTC', 'Asia/Seoul', 'Asia/Tokyo']);
  await expectAgreement(page, account);
});

test('one write that changes rows of two collections shows them together, and streams back once', async ({
  page,
  context,
}) => {
  const account = await signUpAtBar(page);
  await changeSettings(page, { caffeineDailyLimitMg: 300 });
  await expectAgreement(page, account);
  await expectStored(page, 'userSettings', [{ caffeineDailyLimitMg: 300 }]);
  // A route that changes both in one transaction, as a brew that moves a grinder's baseline does.
  // No route of the server does yet.
  await context.route('**/api/bar', async (route) => {
    const txid = await sql(
      `WITH moved AS (
         UPDATE bars SET time_zone = 'Asia/Seoul', updated_at = now()
         WHERE id IN (SELECT bar_id FROM bar_members WHERE user_id = '${account.user.id}')
         RETURNING 1
       ), limited AS (
         UPDATE user_settings SET caffeine_daily_limit_mg = 250, updated_at = now()
         WHERE user_id = '${account.user.id}' RETURNING 1
       ) SELECT pg_current_xact_id()::xid FROM moved, limited`,
    );
    await route.fulfill({ json: { txid: Number(txid) } });
  });
  // Neither streams until both are answered for, as when Electric is slow.
  let connected = false;
  await context.route('**/api/shapes/**', (route) =>
    connected ? route.fallback() : route.abort('connectionrefused'),
  );
  await endOpenRequests(context);
  const writes = watchWrites(context);
  const predict = () =>
    page.evaluate(async () => {
      const { write } = await import(/* @vite-ignore */ '/src/lib/collections.ts');
      const { bars } = await import(/* @vite-ignore */ '/src/lib/synced/bars.ts');
      const { userSettings } = await import(/* @vite-ignore */ '/src/lib/synced/userSettings.ts');
      write((predict: (change: () => void) => void) => {
        bars.update([...bars.keys()][0], (bar: { timeZone: string }) => {
          bar.timeZone = 'Asia/Seoul';
        });
        predict(() => {
          userSettings.update(
            [...userSettings.keys()][0],
            (row: { caffeineDailyLimitMg: number }) => {
              row.caffeineDailyLimitMg = 250;
            },
          );
        });
      });
    });
  const both = async (shown: Page) => {
    await expect(zoneShown(shown, 'Asia/Seoul')).toBeVisible({ timeout: APP_LOAD_TIMEOUT });
    await expectShown(shown, 'userSettings', { caffeineDailyLimitMg: 250 });
  };
  const answered = page.waitForResponse('**/api/bar');
  await predict();
  await both(page);
  expect((await answered).ok()).toBe(true);
  // Taken by the server and not streamed: the next page has both all the same.
  await expect.poll(() => shownRows(page, 'userSettings')).toHaveLength(1);
  await page.waitForTimeout(1000);
  await page.reload();
  await expectBarOf(page, account, 'Asia/Seoul');
  await both(page);

  connected = true;
  await expect(syncStatus(page)).toHaveCount(0, { timeout: SYNC_TIMEOUT });
  await both(page);
  await expectAgreement(page, account);
  // The rows it predicted are not requests of their own.
  expect(writes.map(({ what }) => what)).toEqual([zoneWrite('Asia/Seoul')]);
});

const newer = { min: API_PROTOCOL_VERSION + 1, max: API_PROTOCOL_VERSION + 1 };

test('a server that speaks another protocol gets no writes, and loses none', async ({
  page,
  context,
}) => {
  const account = await signUpAtBar(page);
  await expectBarOf(page, account);
  await expectStored(page, 'bars', [{ timeZone: 'UTC' }]);
  await context.route('**/api/compatibility', (route) => route.fulfill({ json: newer }));
  await page.reload();
  // The prompt hides the page from assistive technology until it is put off.
  await keepWorkingOffline(page);
  await expect(syncStatus(page)).toHaveText('Update the app to sync');
  const writes = watchWrites(context);
  await moveBar(page, 'Asia/Seoul');
  await expect(syncStatus(page)).toHaveText('Update the app to sync · 1 unsaved');
  await page.reload();
  // Each load asks again.
  await keepWorkingOffline(page);
  await expect(zoneShown(page, 'Asia/Seoul')).toBeVisible();
  await expect(syncStatus(page)).toHaveText('Update the app to sync · 1 unsaved');
  // Longer than a first retry would take.
  await page.waitForTimeout(3000);
  expect(writes).toEqual([]);

  await context.unroute('**/api/compatibility');
  await page.reload();
  await expectServer(page, account, 'bars', { timeZone: 'Asia/Seoul' });
  await expect(syncStatus(page)).toHaveCount(0);
});

test('a server upgraded under an open page pauses the queue, and its return resumes it', async ({
  page,
  context,
}) => {
  const account = await signUpAtBar(page);
  await expectBarOf(page, account);
  const error = { code: 'INCOMPATIBLE_PROTOCOL', error: 'Update required', protocol: newer };
  await context.route(WRITES, (route) => route.fulfill({ status: 426, json: error }));
  await moveBar(page, 'Asia/Seoul');
  await keepWorkingOffline(page);
  await expect(syncStatus(page)).toHaveText('Update the app to sync · 1 unsaved');
  await changeSettings(page, { caffeineDailyLimitMg: 300 });
  await expect(syncStatus(page)).toHaveText('Update the app to sync · 2 unsaved');

  await context.unroute(WRITES);
  // As `watchUpdates` does when the page is returned to.
  await page.evaluate(async () => {
    const { checkCompatibility } = await import(/* @vite-ignore */ '/src/lib/compatibility.ts');
    await checkCompatibility(true);
  });
  await expectServer(page, account, 'bars', { timeZone: 'Asia/Seoul' });
  await expectServer(page, account, 'userSettings', { caffeineDailyLimitMg: 300 });
  await expect(syncStatus(page)).toHaveCount(0);
});

test('a tab carries on once another has signed the account in again', async ({ page, context }) => {
  const account = await signUpAtBar(page);
  const second = await context.newPage();
  await second.goto(BAR_SETTINGS);
  await expectBarOf(second, account);
  await endSession(page.request, account);
  for (const tab of [page, second])
    await expect(signedOut(tab)).toBeVisible({ timeout: SYNC_TIMEOUT });

  // As a password change does: the new token replaces the old one in its place.
  const again = await newSession(page.request, account);
  await page.evaluate((token) => localStorage.setItem('dial-auth-token', token), again.token);
  await expect(signedOut(second)).toHaveCount(0);
  await moveBar(second, 'Asia/Seoul');
  await expectServer(second, again, 'bars', { timeZone: 'Asia/Seoul' });
});

test('an ended session keeps the queue until the same account signs in again', async ({
  page,
  context,
}) => {
  const account = await signUpAtBar(page);
  await changeSettings(page, { caffeineDailyLimitMg: 300 });
  await expectAgreement(page, account);
  await expectStored(page, 'userSettings', [{ caffeineDailyLimitMg: 300 }]);
  await endSession(page.request, account);
  const notice = signedOut(page);
  await expect(notice).toBeVisible({ timeout: SYNC_TIMEOUT });
  await moveBar(page, 'Asia/Seoul');
  await expect(syncStatus(page)).toHaveText('Signed out · 1 unsaved');
  await page.reload();
  await expectBarOf(page, account, 'Asia/Seoul');
  await expectShown(page, 'userSettings', { caffeineDailyLimitMg: 300 });
  await expect(notice).toBeVisible();

  const writes = watchWrites(context);
  await (await openSignedOut(page)).getByRole('button', { name: 'Sign in again' }).click();
  await expect(page).toHaveURL(/\/login\?redirect=/, { timeout: APP_LOAD_TIMEOUT });
  await signIn(page, account);
  await expectBarOf(page, account, 'Asia/Seoul');
  // By itself, with the new session.
  await expect
    .poll(() => writes.map(({ what }) => what), { timeout: SYNC_TIMEOUT })
    .toEqual([zoneWrite('Asia/Seoul')]);
  expect(writes[0]?.token).not.toBe(account.token);
  await expect(syncStatus(page)).toHaveCount(0);
  await expectServer(page, await newSession(page.request, account), 'bars', {
    timeZone: 'Asia/Seoul',
  });
});

test('two devices editing one row keep both fields, and the last edit of the same one', async ({
  page,
  browser,
  isMobile,
}) => {
  test.skip(isMobile, NOT_LAYOUT);
  const account = await signUpAtBar(page);
  await changeSettings(page, { caffeineDailyLimitMg: 300 });
  await expectAgreement(page, account);

  const other = await browser.newContext({ storageState: await page.context().storageState() });
  const tablet = await other.newPage();
  await tablet.goto(BAR_SETTINGS);
  await expectShown(tablet, 'userSettings', { caffeineDailyLimitMg: 300 });

  // The first device changes the limit offline. Meanwhile the other changes it and the bedtime.
  const reconnect = await disconnect(page.context());
  await changeSettings(page, { caffeineDailyLimitMg: 100 });
  await changeSettings(tablet, { bedtime: '21:00' });
  await changeSettings(tablet, { caffeineDailyLimitMg: 200 });
  await expectServer(page, account, 'userSettings', {
    caffeineDailyLimitMg: 200,
    bedtime: '21:00',
  });

  // Its edit was made first and arrives last, so its limit stands. The bedtime is nobody else's.
  await reconnect();
  const merged = { caffeineDailyLimitMg: 100, bedtime: '21:00' };
  await expectServer(page, account, 'userSettings', merged);
  await expectShown(tablet, 'userSettings', merged);
  await expectShown(page, 'userSettings', merged);
  await other.close();
});
