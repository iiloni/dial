import { type BrowserContext, expect, type Page, test } from './fixtures';
import {
  APP_LOAD_TIMEOUT,
  adminHeaders,
  changeSettings,
  disconnect,
  expectServer,
  keptData,
  newSession,
  openSettings,
  origin,
  SYNC_TIMEOUT,
  signedOut,
  signIn,
  signUp,
  type TestAccount,
} from './helpers';

const ACCOUNT = '/settings/account';
const sessions = (page: Page) => page.getByRole('list', { name: 'Sessions' }).getByRole('listitem');

const trySignIn = (page: Page, account: TestAccount, password: string) =>
  page.request.post('/api/auth/sign-in/email', {
    headers: { Origin: origin() },
    data: { email: account.email, password },
  });

test('a temporary password from an admin is replaced, and the name is changed', async ({
  page,
}) => {
  const account = await signUp(page);
  const reset = await page.request.post(`/api/admin/users/${account.user.id}/reset-password`, {
    headers: await adminHeaders(page.request),
  });
  const { temporaryPassword } = (await reset.json()) as { temporaryPassword: string };
  await page.goto('/login?redirect=/settings/account');
  await page.evaluate(() => localStorage.clear());
  await page.goto('/login?redirect=/settings/account');
  await signIn(page, account, temporaryPassword);
  await expect(page).toHaveURL(new RegExp(`${ACCOUNT}$`), { timeout: APP_LOAD_TIMEOUT });

  await page.getByRole('button', { name: 'Change password' }).click();
  const password = page.getByRole('dialog', { name: 'Change password' });
  const fill = async (current: string) => {
    await password.getByLabel('Current password').fill(current);
    await password.getByLabel('New password', { exact: true }).fill('my-own-password');
    await password.getByLabel('Confirm new password').fill('my-own-password');
    await password.getByRole('button', { name: 'Save password' }).click();
  };
  await fill('not-the-password');
  await expect(password.getByRole('alert')).toBeVisible();
  await fill(temporaryPassword);
  await expect(password).toHaveCount(0);
  expect((await trySignIn(page, account, temporaryPassword)).ok()).toBe(false);
  expect((await trySignIn(page, account, 'my-own-password')).ok()).toBe(true);

  // This device goes on, on the session it was given.
  await page.getByRole('button', { name: 'Change name' }).click();
  const name = page.getByRole('dialog', { name: 'Change name' });
  await name.getByLabel('Name').fill('Robin');
  await name.getByRole('button', { name: 'Save name' }).click();
  await expect(name).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Account: Robin' })).toBeVisible();
  await changeSettings(page, { currency: 'EUR' });
  await expect(signedOut(page)).toHaveCount(0);
});

test('another device is signed out from the list of sessions', async ({ page }) => {
  const account = await signUp(page);
  const tablet = await newSession(page.request, account);
  await newSession(page.request, account);
  await newSession(page.request, account);
  await openSettings(page, 'Account');
  await expect(sessions(page)).toHaveCount(4, { timeout: APP_LOAD_TIMEOUT });
  await expect(sessions(page).first()).toContainText('This device');
  // The newest first after this one, so the tablet is last.
  await sessions(page)
    .last()
    .getByRole('button', { name: /^Sign out/ })
    .click();
  await expect(sessions(page)).toHaveCount(3);
  const refused = await page.request.patch('/api/bar', {
    headers: { ...tablet.headers, 'X-Dial-Protocol': '1' },
    data: { timeZone: 'UTC' },
  });
  expect(refused.status()).toBe(401);
  await page.getByRole('button', { name: 'Sign out all other devices' }).click();
  await expect(sessions(page)).toHaveCount(1);
  await expect(sessions(page)).toContainText('This device');
  await expectServer(page, account, 'bars', { timeZone: account.timeZone });
});

async function openDelete(page: Page) {
  await page.getByRole('button', { name: 'Delete account' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete your account?' });
  const send = async (password: string) => {
    await dialog.getByLabel('Your password').fill(password);
    await dialog.getByRole('button', { name: 'Delete account' }).click();
  };
  return { dialog, send };
}

/** The page has opened its account's data, so there is something to delete. */
const hasData = (page: Page) =>
  expect.poll(() => keptData(page), { timeout: APP_LOAD_TIMEOUT }).not.toEqual([]);

async function secondTab(context: BrowserContext) {
  const tab = await context.newPage();
  await tab.goto('/settings/bar');
  await expect(tab.getByRole('region', { name: 'Time zone' })).toBeVisible({
    timeout: APP_LOAD_TIMEOUT,
  });
  return tab;
}

test('deleting the account removes it from the server, this device and its other tabs', async ({
  page,
  context,
}) => {
  const account = await signUp(page, undefined, ACCOUNT);
  await changeSettings(page, { currency: 'EUR' });
  await expectServer(page, account, 'userSettings', { currency: 'EUR' });
  const tab = await secondTab(context);
  await hasData(page);

  const { dialog, send } = await openDelete(page);
  await send('not-the-password');
  await expect(dialog.getByRole('alert')).toHaveText('That is not your password.');
  await send('password123');
  for (const each of [page, tab])
    await expect(each).toHaveURL(/\/login(\?|$)/, { timeout: APP_LOAD_TIMEOUT });
  await expect.poll(() => keptData(page), { timeout: APP_LOAD_TIMEOUT }).toEqual([]);
  const kept = await page.evaluate(() => JSON.stringify(localStorage));
  expect(kept).not.toContain(account.email);
  expect((await trySignIn(page, account, 'password123')).ok()).toBe(false);
});

test('the account page says what needs the server, and still signs out', async ({
  page,
  context,
}) => {
  await signUp(page, undefined, ACCOUNT);
  await expect(sessions(page)).toHaveCount(1, { timeout: APP_LOAD_TIMEOUT });
  await hasData(page);
  await disconnect(context);
  await expect(page.getByText(/^You are offline\./)).toBeVisible({ timeout: SYNC_TIMEOUT });
  for (const name of ['Change name', 'Change password', 'Delete account'])
    await expect(page.getByRole('button', { name })).toBeDisabled();
  await page.getByRole('main').getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page).toHaveURL(/\/login$/, { timeout: APP_LOAD_TIMEOUT });
  await expect.poll(() => keptData(page), { timeout: APP_LOAD_TIMEOUT }).toEqual([]);
});
