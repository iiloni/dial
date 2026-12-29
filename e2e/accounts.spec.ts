import { type CDPSession, expect, type Page, test } from './fixtures';
import {
  APP_LOAD_TIMEOUT,
  addAccount,
  disconnect,
  expectBarOf,
  expectPageOf,
  expectServer,
  expectStored,
  keptData,
  moveBar,
  openAccounts,
  queuedCount,
  settled,
  signIn,
  signOutAccount,
  signUp,
  signUpAtBar,
  switchAccount,
  type TestAccount,
  WRITES,
} from './helpers';

/** A swipe across the account's avatar: sideways with a mouse, or with a real finger. */
async function swipeAvatar(page: Page, isMobile: boolean) {
  const avatar = page.getByRole('button', { name: /^Account: / }).locator('[data-account-avatar]');
  const box = await settled(avatar);
  const y = box.y + box.height / 2;
  const from = box.x + box.width / 2;
  const points = [-6, -12, -18, -24, -30].map((dx) => ({ x: from + dx, y }));
  if (!isMobile) {
    await page.mouse.move(from, y);
    await page.mouse.down();
    for (const point of points) await page.mouse.move(point.x, point.y);
    await page.mouse.up();
    return;
  }
  const session: CDPSession = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', point?: { x: number; y: number }) =>
    session.send('Input.dispatchTouchEvent', { type, touchPoints: point ? [point] : [] });
  await send('touchStart', { x: from, y });
  for (const point of points) {
    await send('touchMove', point);
    await page.waitForTimeout(16);
  }
  await send('touchEnd');
}

test('accounts signed in together keep their own pages, at their own addresses', async ({
  page,
  isMobile,
}) => {
  const first = await signUp(page, 'Europe/Lisbon');
  // One account has nobody to be told apart from.
  await expect(page).toHaveURL(/^https?:\/\/[^/]+\/$/);

  const second = await addAccount(page, 'Asia/Seoul');
  // With several signed in, the address says whose page it is.
  await expect(page).toHaveURL(/\/u\/2\/$/);

  // A swipe across the avatar goes to the other account. The browser's cookie stays the second
  // account's; the bearer token says whose page it is.
  await swipeAvatar(page, isMobile);
  await expect(page.getByText(`Switched to ${first.email}`)).toBeVisible({
    timeout: APP_LOAD_TIMEOUT,
  });
  await expect(page).toHaveURL(/\/u\/1\/$/);
  await expectPageOf(page, first);
  await expect(page.getByRole('button', { name: `Account: ${second.email}` })).toHaveCount(0);

  // The list marks the account in use, and a tap on another switches to it.
  const list = await openAccounts(page);
  await expect(list.getByRole('button', { name: first.email, exact: true })).toHaveAttribute(
    'aria-current',
    'true',
  );
  await list.getByRole('button', { name: second.email, exact: true }).click();
  await expectPageOf(page, second);
  await expect(page).toHaveURL(/\/u\/2\/$/);
  await switchAccount(page, first);
  await expectPageOf(page, first);
});

test('tabs show different accounts side by side, and signing one out leaves the rest', async ({
  page,
}) => {
  // This scenario signs in three times and loads both tabs repeatedly.
  test.slow();
  const first = await signUp(page, 'Europe/Lisbon');
  const second = await addAccount(page, 'Asia/Seoul');

  // A new tab starts as the account last used.
  const tab = await page.context().newPage();
  await tab.goto('/');
  await expectPageOf(tab, second);
  await expect(tab).toHaveURL(/\/u\/2\/$/);

  // The other tab keeps the second account through a switch here and a reload.
  await switchAccount(page, first);
  await expectPageOf(page, first);
  await tab.reload();
  await expectPageOf(tab, second);
  await expect(tab).toHaveURL(/\/u\/2\/$/);

  // Signing out elsewhere leaves this page as it is, and ends the session on the server. The
  // tab that showed the account moves to the one left, which needs no number.
  await signOutAccount(page, second);
  await expectPageOf(page, first);
  await expectPageOf(tab, first);
  await expect(tab).toHaveURL(/^https?:\/\/[^/]+\/$/);
  await tab.close();

  // Signing out the account in use goes on as another, and to sign-in only when none is left.
  const third = await addAccount(page);
  await expect(page).toHaveURL(/\/u\/3\/$/);
  await signOutAccount(page, third);
  await expectPageOf(page, first);
  await signOutAccount(page, first);
  await expect(page).toHaveURL(/\/login$/, { timeout: APP_LOAD_TIMEOUT });
  await expect(page.getByRole('button', { name: /^Back to / })).toBeHidden();
  expect(
    await page.evaluate(() => [
      localStorage.getItem('dial-auth-token'),
      localStorage.getItem('dial-accounts'),
    ]),
  ).toEqual([null, null]);
});

test('a page whose account signed out elsewhere does nothing as another', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'Requests do not depend on the layout.');
  const first = await signUp(page);
  // The browser's cookie is now this account's.
  const second = await addAccount(page);
  await page.goto('/u/1/');
  await expectPageOf(page, first);
  // An unsaved draft keeps the page where it is.
  await page.evaluate(async () => {
    const { holdUpdateReload } = await import(
      /* @vite-ignore */ '/src/lib/useUpdateReloadBlocked.ts'
    );
    holdUpdateReload();
  });

  const tab = await page.context().newPage();
  await tab.goto('/u/2/');
  await expectPageOf(tab, second);
  await signOutAccount(tab, first);

  const session = await page.evaluate(async () => {
    const { authClient } = await import(/* @vite-ignore */ '/src/lib/auth.ts');
    const { data } = await authClient.getSession();
    await authClient.signOut();
    return data;
  });
  expect(session).toBeNull();
  // It stays for the draft's sake, as nobody.
  await expect(page).toHaveURL(/\/u\/1\/$/);
  await expect(page.getByRole('button', { name: /^Account: / })).toHaveCount(0);
  // The other account's session outlived it.
  const written = await page.request.patch('/api/bar', {
    headers: second.headers,
    data: { timeZone: 'Asia/Tokyo' },
  });
  expect(written.ok()).toBeTruthy();
  await tab.close();
});

test('what a closing tab still had open is deleted without another start', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'What is left on the device does not depend on the layout.');
  const kept = async (on: Page) => (await keptData(on)).filter((name) => name.includes('gone'));
  // A worker has the database's file open, as a tab's does, until the app has failed to delete it.
  const tab = await page.context().newPage();
  await tab.goto('/login');
  await tab.evaluate(async () => {
    const code = `(async () => {
      const root = await navigator.storage.getDirectory();
      await root.getFileHandle('dial-gone.sqlite-journal', { create: true });
      const file = await root.getFileHandle('dial-gone.sqlite', { create: true });
      const handle = await file.createSyncAccessHandle();
      new BroadcastChannel('in-use').onmessage = () => handle.close();
      postMessage('open');
    })()`;
    const worker = new Worker(URL.createObjectURL(new Blob([code])));
    await new Promise((resolve) => {
      worker.onmessage = resolve;
    });
    Object.assign(window, { worker });
    localStorage.setItem('dial-account-removed:gone', 'true');
  });
  expect(await kept(tab)).toHaveLength(2);

  await page.addInitScript(() => {
    const remove = FileSystemDirectoryHandle.prototype.removeEntry;
    FileSystemDirectoryHandle.prototype.removeEntry = async function (...args) {
      try {
        await remove.apply(this, args);
      } catch (error) {
        Object.assign(window, { refused: (error as Error).name });
        new BroadcastChannel('in-use').postMessage('refused');
        throw error;
      }
    };
  });
  await page.goto('/login');
  await expect.poll(() => kept(page)).toEqual([]);
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('dial-account-removed:gone')))
    .toBeNull();
  // The first try did fail.
  expect(await page.evaluate(() => (window as unknown as { refused?: string }).refused)).toBe(
    'NoModificationAllowedError',
  );
});

/**
 * Opens a tab that stays in the middle of signing an account out until `goOn`: either waiting for the
 * server, or in a step that deletes its data. The step itself is done by then, as what the tab does
 * next is what matters. A tab stuck in the deletion hears nothing from the other tabs until it goes on,
 * or it would load again once the account is back, and never go on at all.
 */
async function openStuckTab(page: Page, at: 'server' | 'deletion') {
  const tab = await page.context().newPage();
  await tab.addInitScript((at) => {
    const freed = new Promise((resolve) => window.addEventListener('test-go-on', resolve));
    const stop = () => {
      Object.assign(window, { isStuck: true });
      return freed;
    };
    if (at === 'deletion') {
      const missed: StorageEvent[] = [];
      let hears = true;
      // Before the app's own listeners.
      window.addEventListener('storage', (event) => {
        if (hears) return;
        event.stopImmediatePropagation();
        missed.push(event);
      });
      freed.then(() => {
        hears = true;
        for (const { key, oldValue, newValue, storageArea } of missed)
          window.dispatchEvent(
            new StorageEvent('storage', { key, oldValue, newValue, storageArea }),
          );
      });
      const remove = FileSystemDirectoryHandle.prototype.removeEntry;
      FileSystemDirectoryHandle.prototype.removeEntry = async function (...args) {
        await remove.apply(this, args);
        hears = false;
        await stop();
      };
      return;
    }
    const send = window.fetch;
    // The app gives up on the server after five seconds, which this does not listen to.
    window.fetch = async (input, init) => {
      const answer = await send(input, init);
      const url = input instanceof Request ? input.url : String(input);
      if (url.endsWith('/api/auth/sign-out')) await stop();
      return answer;
    };
  }, at);
  await tab.goto('/');
  return tab;
}

const goOn = (tab: Page) => tab.evaluate(() => window.dispatchEvent(new Event('test-go-on')));

/** Signs the account out in a tab that then gets stuck. */
async function getStuck(tab: Page, account: TestAccount) {
  const list = await openAccounts(tab);
  await list.getByRole('button', { name: `Sign out ${account.email}`, exact: true }).click();
  await tab
    .getByRole('dialog', { name: `Sign out ${account.email}?` })
    .getByRole('button', { name: 'Sign out', exact: true })
    .click();
  await expect
    .poll(() => tab.evaluate(() => 'isStuck' in window), { timeout: APP_LOAD_TIMEOUT })
    .toBe(true);
}

async function openSignIn(page: Page) {
  await page.goto('/login');
  await expect(page.getByLabel('Email')).toBeVisible({ timeout: APP_LOAD_TIMEOUT });
}

/** `tab` goes on, and what was changed on `page` since it signed in again is kept, and is sent. */
async function expectKept(page: Page, tab: Page, account: TestAccount) {
  await expectBarOf(page, account);
  const reconnect = await disconnect(page.context(), WRITES);
  await moveBar(page, 'Asia/Tokyo');
  await expect.poll(() => queuedCount(page, account)).toBe(1);
  const token = () =>
    page.evaluate((id) => {
      const accounts = JSON.parse(localStorage.getItem('dial-accounts') ?? '[]');
      return accounts.find(({ user }: { user: { id: string } }) => user.id === id)?.token;
    }, account.user.id);
  const session = await token();
  expect(session).toBeTruthy();
  // Still the page that began to sign out.
  expect(await tab.evaluate(() => 'isStuck' in window)).toBe(true);
  await goOn(tab);
  // Longer than the rest of a sign-out takes.
  await page.waitForTimeout(4000);
  expect(await token()).toBe(session);
  await page.reload();
  await expectBarOf(page, account, 'Asia/Tokyo');
  await reconnect();
  const headers = { Authorization: `Bearer ${session}` };
  await expectServer(page, { headers }, 'bars', { timeZone: 'Asia/Tokyo' });
}

test('signing in again during a sign-out keeps what is changed from then on', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'What is kept does not depend on the layout.');
  test.slow();
  const account = await signUpAtBar(page, 'Europe/Lisbon');
  const tab = await openStuckTab(page, 'server');
  await expectPageOf(tab, account);
  await getStuck(tab, account);
  await openSignIn(page);
  await signIn(page, account);
  await expectKept(page, tab, account);
});

for (const which of ['the account in use', 'another account'])
  test(`signing in again does not wait for good for a tab stuck signing out ${which}`, async ({
    page,
    isMobile,
  }) => {
    const isOther = which === 'another account';
    test.skip(isMobile && isOther, 'The one with the account in use runs on both layouts.');
    test.slow();
    const account = await signUpAtBar(page, 'Europe/Lisbon');
    await expectStored(page, 'bars', [{ timeZone: 'Europe/Lisbon' }]);
    const tab = await openStuckTab(page, 'deletion');
    await expectPageOf(tab, account);
    if (isOther) await addAccount(tab);
    // Its database can be deleted only once no other tab has it open. The sign-in page has not, and
    // has to open too while the tab is stuck.
    if (isOther) await openSignIn(page);
    else await page.goto('about:blank');
    await getStuck(tab, account);
    if (!isOther) await openSignIn(page);
    await signIn(page, account);
    await expect(page.getByRole('button', { name: 'Finishing sign-out…' })).toBeDisabled();
    // It waits for 20 seconds.
    await expect(page.getByRole('button', { name: /^Account: / })).toBeVisible({
      timeout: APP_LOAD_TIMEOUT + 25_000,
    });
    await expectKept(page, tab, account);
  });

test('an account signed in past a stuck tab can be signed out again', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'Signing out does not depend on the layout.');
  test.slow();
  const account = await signUpAtBar(page, 'Europe/Lisbon');
  await expectStored(page, 'bars', [{ timeZone: 'Europe/Lisbon' }]);
  const tab = await openStuckTab(page, 'deletion');
  await expectPageOf(tab, account);
  await page.goto('about:blank');
  await getStuck(tab, account);
  await openSignIn(page);
  await signIn(page, account);
  // Each waits for the stuck tab for 20 seconds.
  await expect(page.getByRole('button', { name: /^Account: / })).toBeVisible({
    timeout: APP_LOAD_TIMEOUT + 25_000,
  });
  const list = await openAccounts(page);
  await list.getByRole('button', { name: `Sign out ${account.email}`, exact: true }).click();
  await page
    .getByRole('dialog', { name: `Sign out ${account.email}?` })
    .getByRole('button', { name: 'Sign out', exact: true })
    .click();
  await expect(page).toHaveURL(/\/login$/, { timeout: APP_LOAD_TIMEOUT + 25_000 });
  expect(await page.evaluate(() => localStorage.getItem('dial-auth-token'))).toBeNull();
});

test('an address names its account, as a bookmark of it does', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Addresses do not depend on the layout.');
  const first = await signUp(page);
  const second = await addAccount(page);

  // The tab shows the second account; the address asks for the first.
  await page.goto('/u/1/');
  await expectPageOf(page, first);
  await expect(page).toHaveURL(/\/u\/1\/$/);
  await page.reload();
  await expectPageOf(page, first);

  // Another tab opens the other account's address beside it.
  const tab = await page.context().newPage();
  await tab.goto('/u/2/');
  await expectPageOf(tab, second);
  await tab.close();

  // An address of an account that signed out asks for it, then carries on to its page.
  await signOutAccount(page, second);
  await page.goto('/u/2/?from=bookmark');
  await expect(page).toHaveURL(/\/login\?redirect=%2F%3Ffrom%3Dbookmark$/, {
    timeout: APP_LOAD_TIMEOUT,
  });
  await signIn(page, second);
  // It signs in again with the number its bookmarks name.
  await expect(page).toHaveURL(/\/u\/2\/\?from=bookmark$/, { timeout: APP_LOAD_TIMEOUT });
  await expectPageOf(page, second);
  // A number nobody has on this device asks to sign in, too.
  await page.goto('/u/9/');
  await expect(page).toHaveURL(/\/login$/, { timeout: APP_LOAD_TIMEOUT });
  await expect(page.getByRole('button', { name: /^Back to / })).toBeVisible({
    timeout: APP_LOAD_TIMEOUT,
  });
});

test('putting the accounts in order renumbers their addresses, in every open tab', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'Addresses do not depend on the layout.');
  const first = await signUp(page);
  const second = await addAccount(page);
  await expect(page).toHaveURL(/\/u\/2\/$/);
  const tab = await page.context().newPage();
  await tab.goto('/u/1/');
  await expectPageOf(tab, first);

  const list = await openAccounts(page);
  await page.getByRole('button', { name: `Move ${second.email}` }).press('ArrowUp');
  await expect(list.getByRole('listitem').first()).toContainText(second.email);

  // Both tabs keep their accounts and take their new numbers, without loading again.
  await expect(page).toHaveURL(/\/u\/1\/$/);
  await expect(tab).toHaveURL(/\/u\/2\/$/);
  await expectPageOf(tab, first);
  // The new numbers hold across loads.
  await page.goto('/u/1/');
  await expectPageOf(page, second);
  await tab.reload();
  await expect(tab).toHaveURL(/\/u\/2\/$/, { timeout: APP_LOAD_TIMEOUT });
  await expectPageOf(tab, first);
  await tab.close();
});
