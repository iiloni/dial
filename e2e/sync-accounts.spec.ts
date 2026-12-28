import { codeOf } from './builds';
import { type BrowserContext, expect, type Page, test } from './fixtures';
import {
  APP_LOAD_TIMEOUT,
  addAccount,
  BAR_SETTINGS,
  beginSignOut,
  changeSettings,
  createAccount,
  disconnect,
  endSession,
  expectBarOf,
  expectServer,
  expectShown,
  expectStored,
  keptData,
  moveBar,
  newSession,
  openAccounts,
  openSignedOut,
  queuedCount,
  SYNC_TIMEOUT,
  serverRows,
  shownRows,
  signedOut,
  signIn,
  signOutAccount,
  signUpAtBar,
  switchAccount,
  syncStatus,
  type TestAccount,
  WRITES,
  watchWrites,
  zoneShown,
  zoneWrite,
} from './helpers';

/** Long enough for a write that should never be sent to have been. */
const QUIET_MS = 4000;

/** What a device keeps for an account while it is signed in. */
const dataOf = ({ user }: TestAccount) => [
  `dial-${user.id}.sqlite`,
  `dial-${user.id}.sqlite-journal`,
  `dial-${user.id}.sqlite-wal`,
  `dial-outbox-${user.id}`,
];
const keptFor = async (page: Page, account: TestAccount) =>
  (await keptData(page)).filter((name) => name.includes(account.user.id));

/** The page's rows are the account's, whose settings row (if any) names it, and nobody else's. */
async function expectOnlyRowsOf(page: Page, account: TestAccount, zone: string) {
  expect(await shownRows(page, 'bars')).toEqual([expect.objectContaining({ timeZone: zone })]);
  for (const { userId } of await shownRows(page, 'userSettings'))
    expect(userId).toBe(account.user.id);
}

/** The account's settings as it signed up with them, the mode alone: no other account's edit is in. */
function expectNoEdits(rows: Record<string, unknown>[], account: TestAccount) {
  expect(rows).toEqual([
    expect.objectContaining({
      userId: account.user.id,
      mode: 'streamlined',
      caffeineDailyLimitMg: 400,
    }),
  ]);
  expect(rows[0]?.updatedAt).toBe(rows[0]?.createdAt);
}

test('accounts on one device never see or send each other’s rows and queued writes', async ({
  page,
  context,
}) => {
  test.slow();
  const first = await signUpAtBar(page, 'Europe/Lisbon');
  await changeSettings(page, { caffeineDailyLimitMg: 111 });
  await expectServer(page, first, 'userSettings', { caffeineDailyLimitMg: 111 });
  await expectStored(page, 'userSettings', [{ caffeineDailyLimitMg: 111 }]);
  const reconnect = await disconnect(context, WRITES);
  await moveBar(page, 'Europe/Oslo');

  // Another account signs in on the same device, with the first one's write still queued.
  const second = await addAccount(page, 'Asia/Seoul');
  await expectBarOf(page, second);
  expectNoEdits(await shownRows(page, 'userSettings'), second);
  await moveBar(page, 'Asia/Tokyo');
  await expectOnlyRowsOf(page, second, 'Asia/Tokyo');

  // Both are open side by side when the connection comes back.
  const tab = await context.newPage();
  await tab.goto(`/u/1${BAR_SETTINGS}`);
  await expectBarOf(tab, first, 'Europe/Oslo');
  await expectOnlyRowsOf(tab, first, 'Europe/Oslo');
  const writes = watchWrites(context);
  await reconnect();
  await expectServer(page, first, 'bars', { timeZone: 'Europe/Oslo' });
  await expectServer(page, second, 'bars', { timeZone: 'Asia/Tokyo' });
  for (const shown of [tab, page]) await expect(syncStatus(shown)).toHaveCount(0);
  // The browser's cookie is the second account's all along: the token says whose write it is.
  // The second's is not the one it signed up with, since it signed in on the page.
  expect(
    new Set(writes.map(({ what, token }) => `${what} as first: ${token === first.token}`)),
  ).toEqual(
    new Set([
      `${zoneWrite('Europe/Oslo')} as first: true`,
      `${zoneWrite('Asia/Tokyo')} as first: false`,
    ]),
  );
  await expectOnlyRowsOf(page, second, 'Asia/Tokyo');
  await expectOnlyRowsOf(tab, first, 'Europe/Oslo');

  // Nothing of it changes when a page is changed from one account to the other.
  await tab.close();
  await switchAccount(page, first);
  await expectBarOf(page, first, 'Europe/Oslo');
  await expectOnlyRowsOf(page, first, 'Europe/Oslo');
  await expectShown(page, 'userSettings', { caffeineDailyLimitMg: 111 });
  expect(await keptData(page)).toEqual([...dataOf(first), ...dataOf(second)].sort());
});

test('an account not open in any tab keeps its queue until it is switched to', async ({
  page,
  context,
}) => {
  const first = await signUpAtBar(page);
  await expectBarOf(page, first);
  await expectStored(page, 'bars', [{ timeZone: 'UTC' }]);
  const reconnect = await disconnect(context, WRITES);
  await moveBar(page, 'Europe/Oslo');
  const second = await addAccount(page);
  await reconnect();
  await moveBar(page, 'Asia/Tokyo');
  await expectServer(page, second, 'bars', { timeZone: 'Asia/Tokyo' });
  await page.waitForTimeout(QUIET_MS);
  await expectServer(page, first, 'bars', { timeZone: 'UTC' });

  await switchAccount(page, first);
  await expectBarOf(page, first, 'Europe/Oslo');
  await expectServer(page, first, 'bars', { timeZone: 'Europe/Oslo' });
  await expectServer(page, second, 'bars', { timeZone: 'Asia/Tokyo' });
});

test('signing in as another account after a session ended leaves its queue alone', async ({
  page,
  context,
}) => {
  const first = await signUpAtBar(page, 'Europe/Lisbon');
  const second = await createAccount(page.request, 'Asia/Seoul');
  await changeSettings(page, { caffeineDailyLimitMg: 111 });
  await expectServer(page, first, 'userSettings', { caffeineDailyLimitMg: 111 });
  await expectStored(page, 'userSettings', [{ caffeineDailyLimitMg: 111 }]);
  await endSession(page.request, first);
  const notice = signedOut(page);
  await expect(notice).toBeVisible({ timeout: SYNC_TIMEOUT });
  await moveBar(page, 'Europe/Oslo');

  const writes = watchWrites(context);
  await (await openSignedOut(page)).getByRole('button', { name: 'Sign in again' }).click();
  await expect(page).toHaveURL(/\/login\?redirect=/, { timeout: APP_LOAD_TIMEOUT });
  // Until here the page may have tried the first account's again, as the first account.
  for (const { token } of writes.splice(0)) expect(token).toBe(first.token);
  await signIn(page, second);
  await expectBarOf(page, second);
  await page.waitForTimeout(QUIET_MS);
  await expectOnlyRowsOf(page, second, 'Asia/Seoul');
  expect(writes).toEqual([]);
  expectNoEdits(await serverRows(page.request, second, 'userSettings'), second);

  // The first account's data and queue waited for it.
  await openAccounts(page);
  await page.getByRole('link', { name: 'Add account' }).click();
  await expect(page.getByRole('button', { name: /^Back to / })).toBeVisible({
    timeout: APP_LOAD_TIMEOUT,
  });
  await signIn(page, first);
  await expectBarOf(page, first, 'Europe/Oslo');
  await expectServer(page, await newSession(page.request, first), 'bars', {
    timeZone: 'Europe/Oslo',
  });
  await expectServer(page, second, 'bars', { timeZone: 'Asia/Seoul' });
  await expect(syncStatus(page)).toHaveCount(0, { timeout: SYNC_TIMEOUT });
  expect(writes.map(({ what }) => what)).toEqual([zoneWrite('Europe/Oslo')]);
  expect([first.token, second.token]).not.toContain(writes[0]?.token);
});

test('signing out warns about unsent changes, then deletes them and the account’s data', async ({
  page,
  context,
}) => {
  const account = await signUpAtBar(page, 'Europe/Lisbon');
  await expectBarOf(page, account);
  await expectStored(page, 'bars', [{ timeZone: 'Europe/Lisbon' }]);
  const reconnect = await disconnect(context, WRITES);
  await moveBar(page, 'Asia/Seoul');
  await changeSettings(page, { caffeineDailyLimitMg: 111 });
  await expect(syncStatus(page)).toHaveText('Offline · 2 unsaved');
  expect(await keptData(page)).toEqual(dataOf(account).sort());

  const askToSignOut = async () => {
    const list = await openAccounts(page);
    await list.getByRole('button', { name: `Sign out ${account.email}`, exact: true }).click();
  };
  await askToSignOut();
  const confirm = page.getByRole('dialog', { name: `Sign out ${account.email}?` });
  await expect(confirm).toContainText(
    'Signing out deletes 2 changes that have not reached the server.',
  );
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(confirm).toHaveCount(0);
  await page.reload();
  await expectBarOf(page, account, 'Asia/Seoul');

  await askToSignOut();
  await confirm.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page).toHaveURL(/\/login$/, { timeout: APP_LOAD_TIMEOUT });
  expect(await keptData(page)).toEqual([]);

  const writes = watchWrites(context);
  await reconnect();
  await signIn(page, account);
  await expectBarOf(page, account);
  await page.waitForTimeout(QUIET_MS);
  await expectOnlyRowsOf(page, account, 'Europe/Lisbon');
  expectNoEdits(await shownRows(page, 'userSettings'), account);
  expect(writes).toEqual([]);
});

test('signing out where another tab keeps the queue clears both tabs, and only that account', async ({
  page,
  context,
}) => {
  test.slow();
  const first = await signUpAtBar(page, 'Europe/Lisbon');
  await expectBarOf(page, first);
  const second = await addAccount(page, 'Asia/Seoul');
  await expectBarOf(page, second);
  await expectStored(page, 'bars', [{ timeZone: 'Asia/Seoul' }]);

  // This tab keeps the second account's outbox; the next one shows the same account.
  const writes = watchWrites(context);
  const reconnect = await disconnect(context, WRITES);
  await moveBar(page, 'Asia/Tokyo');
  const tab = await context.newPage();
  await tab.goto(`/u/2${BAR_SETTINGS}`);
  await expectBarOf(tab, second);
  const list = await openAccounts(tab);
  await list.getByRole('button', { name: `Sign out ${second.email}`, exact: true }).click();
  const confirm = tab.getByRole('dialog', { name: `Sign out ${second.email}?` });
  await expect(confirm).toContainText(
    'Signing out deletes 1 change that has not reached the server.',
  );
  await confirm.getByRole('button', { name: 'Sign out', exact: true }).click();

  // Both go on as the account left, with its rows and none of the other's.
  for (const shown of [tab, page]) {
    await expectBarOf(shown, first);
    await expectOnlyRowsOf(shown, first, 'Europe/Lisbon');
  }
  await expect.poll(() => keptFor(page, second)).toEqual([]);
  expect(await keptFor(page, first)).toEqual(dataOf(first).sort());

  writes.length = 0;
  await reconnect();
  await page.waitForTimeout(QUIET_MS);
  expect(writes).toEqual([]);
  await expectServer(page, first, 'bars', { timeZone: 'Europe/Lisbon' });
  await expectServer(page, second, 'bars', { timeZone: 'Asia/Seoul' });
});

test('signing out another account deletes its queue and leaves the one showing alone', async ({
  page,
  context,
}) => {
  const first = await signUpAtBar(page, 'Europe/Lisbon');
  await expectBarOf(page, first);
  const reconnect = await disconnect(context, WRITES);
  await moveBar(page, 'Europe/Oslo');
  const second = await addAccount(page, 'Asia/Seoul');
  await expectBarOf(page, second);
  await moveBar(page, 'Asia/Tokyo');
  await signOutAccount(page, first);
  await expect.poll(() => keptFor(page, first)).toEqual([]);
  await expect(zoneShown(page, 'Asia/Tokyo')).toBeVisible();

  await reconnect();
  await expectServer(page, second, 'bars', { timeZone: 'Asia/Tokyo' });
  await page.waitForTimeout(QUIET_MS);
  await expectServer(page, await newSession(page.request, first), 'bars', {
    timeZone: 'Europe/Lisbon',
  });
});

/** The writes that reach the server from here on. */
function watchArrivals(context: BrowserContext) {
  const arrived: string[] = [];
  context.on('response', (response) => {
    const request = response.request();
    const { pathname } = new URL(request.url());
    if (request.method() !== 'GET' && WRITES.test(pathname))
      arrived.push(`${pathname.replace('/api/', '')} ${request.postData() ?? ''}`);
  });
  return arrived;
}

/** Confirms a sign-out in `tab` after `page` has saved one more change than it says. */
async function confirmTooLate(tab: Page, page: Page, account: TestAccount) {
  const question = tab.getByRole('dialog', { name: `Sign out ${account.email}?` });
  await expect(question).toContainText(
    'Signing out deletes 1 change that has not reached the server.',
  );
  await moveBar(page, 'Asia/Tokyo');
  await expect.poll(() => queuedCount(page, account)).toBe(2);
  const confirm = question.getByRole('button', { name: 'Sign out', exact: true });
  await confirm.click();
  await expect(question).toContainText(
    'There are new changes. Signing out deletes 2 changes that have not reached the server.',
  );
  await expect(question.getByRole('button', { name: 'Cancel' })).toBeFocused();
  return { question, confirm };
}

for (const from of ['the settings', 'the list of accounts', 'another account'])
  test(`signing out from ${from} asks again about a change saved meanwhile`, async ({
    page,
    context,
  }) => {
    test.slow();
    const other = from === 'another account' ? await signUpAtBar(page) : null;
    const account = other
      ? await addAccount(page, 'Europe/Lisbon')
      : await signUpAtBar(page, 'Europe/Lisbon');
    await expectBarOf(page, account);
    await expectStored(page, 'bars', [{ timeZone: 'Europe/Lisbon' }]);
    const tab = await context.newPage();
    if (from === 'the settings') await tab.goto('/settings/account');
    else {
      await tab.goto(other ? `/u/1${BAR_SETTINGS}` : BAR_SETTINGS);
      await expectBarOf(tab, other ?? account);
    }
    const arrived = watchArrivals(context);
    await disconnect(context, WRITES);
    await moveBar(page, 'Europe/Oslo');
    await expect.poll(() => queuedCount(page, account)).toBe(1);

    if (from === 'the settings')
      await tab.getByRole('button', { name: 'Sign out', exact: true }).click();
    else
      await (await openAccounts(tab))
        .getByRole('button', { name: `Sign out ${account.email}`, exact: true })
        .click();
    const { question, confirm } = await confirmTooLate(tab, page, account);
    // Nothing has happened yet.
    expect(await keptFor(tab, account)).toEqual(dataOf(account).sort());
    await expectServer(page, account, 'bars', { timeZone: 'Europe/Lisbon' });

    await confirm.click();
    await expect(question).toBeHidden({ timeout: APP_LOAD_TIMEOUT });
    for (const shown of [page, tab])
      if (other) await expectBarOf(shown, other);
      else await expect(shown).toHaveURL(/\/login/, { timeout: APP_LOAD_TIMEOUT });
    await expect.poll(() => keptFor(tab, account)).toEqual([]);
    expect(arrived).toEqual([]);
  });

test('a sign-out that asks again and is cancelled deletes nothing, and all is sent', async ({
  page,
  context,
  isMobile,
}) => {
  test.skip(isMobile, 'What is sent does not depend on the layout.');
  test.slow();
  const account = await signUpAtBar(page, 'Europe/Lisbon');
  await expectBarOf(page, account);
  await expectStored(page, 'bars', [{ timeZone: 'Europe/Lisbon' }]);
  const tab = await context.newPage();
  await tab.goto('/settings/account');
  const arrived = watchArrivals(context);
  const reconnect = await disconnect(context, WRITES);
  await moveBar(page, 'Europe/Oslo');
  await expect.poll(() => queuedCount(page, account)).toBe(1);
  await tab.getByRole('button', { name: 'Sign out', exact: true }).click();
  const { question } = await confirmTooLate(tab, page, account);
  // Another tab can save while it asks.
  await moveBar(page, 'Asia/Seoul');
  await question.getByRole('button', { name: 'Cancel' }).click();
  await expect(question).toBeHidden();
  expect(arrived).toEqual([]);
  await reconnect();
  await expect
    .poll(() => arrived, { timeout: SYNC_TIMEOUT })
    .toEqual(['Europe/Oslo', 'Asia/Tokyo', 'Asia/Seoul'].map(zoneWrite));
  await expectServer(page, account, 'bars', { timeZone: 'Asia/Seoul' });
  await expectBarOf(page, account, 'Asia/Seoul');
});

test('what waits is not sent while the account signs out, and goes at once if it stays', async ({
  page,
  context,
  isMobile,
}) => {
  test.skip(isMobile, 'What is sent does not depend on the layout.');
  test.slow();
  const account = await signUpAtBar(page, 'Europe/Lisbon');
  await expectBarOf(page, account);
  let answer = () => {};
  const answered = new Promise<void>((resolve) => {
    answer = resolve;
  });
  await context.route('**/api/bar', async (route) => {
    await answered;
    await route.fallback();
  });
  const writes = watchWrites(context);
  const sent = () => writes.map(({ what }) => what);
  await moveBar(page, 'Europe/Oslo');
  await moveBar(page, 'Asia/Tokyo');
  await expect.poll(sent).toEqual([zoneWrite('Europe/Oslo')]);
  await expect.poll(() => queuedCount(page, account)).toBe(2);
  const signOut = await beginSignOut(page, account);
  answer();
  await expectServer(page, account, 'bars', { timeZone: 'Europe/Oslo' });
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.waitForTimeout(QUIET_MS);
  expect(sent()).toEqual([zoneWrite('Europe/Oslo')]);
  await expect(zoneShown(page, 'Asia/Tokyo')).toBeVisible();

  // Its tab closes before it is done, so the account stays.
  await signOut.callOff();
  await expect
    .poll(sent, { timeout: 10_000 })
    .toEqual([zoneWrite('Europe/Oslo'), zoneWrite('Asia/Tokyo')]);
  await expectServer(page, account, 'bars', { timeZone: 'Asia/Tokyo' });
  await expect(syncStatus(page)).toHaveCount(0, { timeout: SYNC_TIMEOUT });
});

test('a page with an open form loads again once that is closed, when its account left and is back', async ({
  page,
  context,
  isMobile,
}) => {
  test.skip(isMobile, 'What a page loads does not depend on the layout.');
  test.slow();
  const account = await signUpAtBar(page, 'Europe/Lisbon');
  await expectBarOf(page, account);
  await expectStored(page, 'bars', [{ timeZone: 'Europe/Lisbon' }]);
  await disconnect(context, /\/api\/user-settings/);
  // Agreed to be lost below.
  await changeSettings(page, { caffeineDailyLimitMg: 111 });
  await expect.poll(() => queuedCount(page, account)).toBe(1);
  await page.evaluate(async () => {
    const { holdUpdateReload } = await import(
      /* @vite-ignore */ '/src/lib/useUpdateReloadBlocked.ts'
    );
    Object.assign(window, { closeForm: holdUpdateReload(), isFirstLoad: true });
  });

  const tab = await context.newPage();
  await tab.goto(BAR_SETTINGS);
  await expectBarOf(tab, account);
  await signOutAccount(tab, account);
  await expect(tab).toHaveURL(/\/login/, { timeout: APP_LOAD_TIMEOUT });
  await signIn(tab, account);
  await expect(tab.getByRole('button', { name: /^Account: / })).toBeVisible({
    timeout: APP_LOAD_TIMEOUT,
  });
  const isFirstLoad = () =>
    page.evaluate(() => 'isFirstLoad' in window).catch(() => 'loading' as const);
  expect(await isFirstLoad()).toBe(true);

  // What the form became is stored first, and then sent by whichever page has the outbox.
  await page.evaluate(async () => {
    const { bars } = await import(/* @vite-ignore */ '/src/lib/synced/bars.ts');
    const { setBarTimeZone } = await import(/* @vite-ignore */ '/src/lib/bars.ts');
    for (const id of bars.keys()) setBarTimeZone(id, 'Asia/Tokyo');
    (window as unknown as { closeForm: () => void }).closeForm();
  });
  await expect.poll(isFirstLoad, { timeout: APP_LOAD_TIMEOUT }).toBe(false);
  await expectBarOf(page, account, 'Asia/Tokyo');
  // Signing out ended the session it signed up with.
  const session = await newSession(page.request, account);
  await expectServer(page, session, 'bars', { timeZone: 'Asia/Tokyo' });
  // The change that was agreed to be lost is.
  expectNoEdits(await serverRows(page.request, session, 'userSettings'), account);
  await expectShown(page, 'userSettings', { caffeineDailyLimitMg: 400 });
});

test('a page still open takes no writes for an account that is signing out', async ({
  page,
  context,
}) => {
  const account = await signUpAtBar(page);
  await expectBarOf(page, account);
  // What a sign-out in another tab sets first, before it ends the session.
  await page.evaluate((id) => {
    localStorage.setItem(`dial-account-removed:${id}`, 'true');
  }, account.user.id);
  const writes = watchWrites(context);
  await expect(moveBar(page, 'Asia/Seoul')).rejects.toThrow(/This account is signing out\./);
  await expect(page.getByText(/This account is signing out\./).first()).toBeVisible();
  await expect(zoneShown(page, 'UTC')).toBeVisible();
  expect(writes).toEqual([]);
});

test('a sign-out cut short before the session went is dropped, and has deleted nothing', async ({
  page,
  context,
}) => {
  const account = await signUpAtBar(page);
  await expectBarOf(page, account);
  await expectStored(page, 'bars', [{ timeZone: 'UTC' }]);
  const reconnect = await disconnect(context, WRITES);
  await moveBar(page, 'Asia/Seoul');
  await expect(syncStatus(page)).toHaveText('Offline · 1 unsaved');
  const mark = `dial-account-removed:${account.user.id}`;
  // The page closed right after the sign-out was confirmed.
  await page.evaluate((mark) => localStorage.setItem(mark, 'true'), mark);
  await page.reload();
  await expectBarOf(page, account, 'Asia/Seoul');
  await expect.poll(() => page.evaluate((mark) => localStorage.getItem(mark), mark)).toBeNull();
  await moveBar(page, 'Asia/Tokyo');
  await reconnect();
  await expectServer(page, account, 'bars', { timeZone: 'Asia/Tokyo' });
});

test('a sign-out cut short after the session went is finished before anything opens', async ({
  page,
}) => {
  const account = await signUpAtBar(page);
  await expectBarOf(page, account);
  await expectStored(page, 'bars', [{ timeZone: 'UTC' }]);
  expect(await keptData(page)).toEqual(dataOf(account).sort());
  // The page closed once it had forgotten the session, with the data still there.
  await page.evaluate((id) => {
    localStorage.setItem(`dial-account-removed:${id}`, 'true');
    for (const key of ['dial-auth-token', 'dial-user', 'dial-accounts'])
      localStorage.removeItem(key);
  }, account.user.id);
  await page.reload();
  await expect(page).toHaveURL(/\/login/, { timeout: APP_LOAD_TIMEOUT });
  await expect(page.getByLabel('Email')).toBeVisible({ timeout: APP_LOAD_TIMEOUT });
  expect(await keptData(page)).toEqual([]);
  const marks = await page.evaluate(() =>
    Object.keys(localStorage).filter((key) => key.startsWith('dial-account-removed')),
  );
  expect(marks).toEqual([]);
});

test('the sign-in page opens nobody’s data', async ({ page, isMobile }) => {
  test.skip(isMobile, 'What a page loads does not depend on the layout.');
  const code = [
    codeOf('/src/lib/syncedCollection.ts', 'syncedCollection'),
    codeOf('/src/lib/collections.ts', 'collections'),
  ];
  const opened: string[] = [];
  page.on('request', (request) => {
    if ([/\/api\/shapes\//, ...code].some((part) => part.test(request.url())))
      opened.push(request.url());
  });
  await signUpAtBar(page);
  // The app itself has them, or their names say nothing below.
  for (const part of code) expect(opened.some((url) => part.test(url))).toBe(true);
  await openAccounts(page);
  await page.getByRole('link', { name: 'Add account' }).click();
  await expect(page.getByRole('button', { name: /^Back to / })).toBeVisible({
    timeout: APP_LOAD_TIMEOUT,
  });
  // Add account changes the route within the signed-in document, which goes on reading its shapes
  // until the reload replaces it. Every document from there on is the sign-in page's own.
  await page.reload({ waitUntil: 'commit' });
  opened.length = 0;
  await expect(page.getByRole('button', { name: /^Back to / })).toBeVisible({
    timeout: APP_LOAD_TIMEOUT,
  });
  await page.waitForTimeout(2000);
  expect(opened).toEqual([]);
});
