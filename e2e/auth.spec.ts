import { API_PROTOCOL_HEADER, API_PROTOCOL_VERSION } from '../packages/shared/src/protocol.ts';
import { expect, test } from './fixtures';
import {
  APP_LOAD_TIMEOUT,
  chooseMode,
  createAccount,
  expectPageOf,
  freshEmail,
  origin,
  signIn,
  signOutAccount,
  signUp,
} from './helpers';

test.describe('a device in Kathmandu', () => {
  test.use({ timezoneId: 'Asia/Kathmandu' });

  test('creating an account sends the device’s time zone for its bar', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/login\?/, { timeout: APP_LOAD_TIMEOUT });
    await page.getByRole('button', { name: 'Need an account? Sign up' }).click();
    await page.getByLabel('Name').fill('Ada');
    await page.getByLabel('Email').fill(freshEmail());
    await page.getByLabel('Password').fill('password123');
    const sent = page.waitForRequest('**/api/auth/sign-up/email');
    await page.getByRole('button', { name: 'Create account', exact: true }).click();
    // Browsers still report the zone by its old name, which names the same one.
    expect((await sent).headers()['x-dial-time-zone']).toMatch(/^Asia\/Kath?mandu$/);
    await chooseMode(page);
    await expect(page.getByRole('button', { name: 'Account: Ada' })).toBeVisible({
      timeout: APP_LOAD_TIMEOUT,
    });
  });
});

test('signing in again returns to the page that was asked for', async ({ page }) => {
  const account = await signUp(page);
  await signOutAccount(page, account);
  await expect(page).toHaveURL(/\/login$/, { timeout: APP_LOAD_TIMEOUT });

  await page.goto('/?from=bookmark');
  await expect(page).toHaveURL(/\/login\?/, { timeout: APP_LOAD_TIMEOUT });
  await signIn(page, account, 'wrongpassword');
  await expect(page.getByText('Invalid email or password', { exact: true })).toBeVisible();

  await signIn(page, account);
  await expect(page).toHaveURL(/\/\?from=bookmark$/, { timeout: APP_LOAD_TIMEOUT });
  await expectPageOf(page, account);
});

test('the web app has no server to choose', async ({ page }) => {
  await page.goto('/setup');
  await expect(page).toHaveURL(/\/login/, { timeout: APP_LOAD_TIMEOUT });
});

test('an unreachable server is said so, and signing in works once it is back', async ({ page }) => {
  const account = await createAccount(page.request);
  await page.goto('/login');
  await page.route('**/api/auth/**', (route) => route.abort());
  await signIn(page, account);
  await expect(page.getByRole('alert')).toHaveText(/Could not reach the Dial server/, {
    timeout: APP_LOAD_TIMEOUT,
  });
  await page.unroute('**/api/auth/**');
  await signIn(page, account);
  await expectPageOf(page, account);
});

test('an admin whose session ended signs in again and returns to the users', async ({ page }) => {
  await page.goto('/settings/admin/users');
  await signIn(page, { email: 'admin@example.com' }, 'adminadmin');
  await expect(page.getByRole('list', { name: 'Users' })).toBeVisible({
    timeout: APP_LOAD_TIMEOUT,
  });
  const token = await page.evaluate(() => localStorage.getItem('dial-auth-token'));
  const ended = await page.request.post('/api/auth/sign-out', {
    headers: { Authorization: `Bearer ${token}`, Origin: origin() },
    data: {},
  });
  expect(ended.ok()).toBeTruthy();
  await page.getByRole('button', { name: 'Refresh users' }).click();
  await expect(page).toHaveURL(/\/login\?redirect=%2Fsettings%2Fadmin%2Fusers$/, {
    timeout: APP_LOAD_TIMEOUT,
  });
  await signIn(page, { email: 'admin@example.com' }, 'adminadmin');
  await expect(page.getByRole('list', { name: 'Users' })).toBeVisible({
    timeout: APP_LOAD_TIMEOUT,
  });
});

test('a page opened after its session ended asks to sign in again', async ({ page }) => {
  await page.goto('/login');
  await signIn(page, { email: 'admin@example.com' }, 'adminadmin');
  await expect(page.getByRole('button', { name: /^Account: / })).toBeVisible({
    timeout: APP_LOAD_TIMEOUT,
  });
  const token = await page.evaluate(() => localStorage.getItem('dial-auth-token'));
  const ended = await page.request.post('/api/auth/sign-out', {
    headers: { Authorization: `Bearer ${token}`, Origin: origin() },
    data: {},
  });
  expect(ended.ok()).toBeTruthy();
  await page.goto('/settings/admin/users');
  await expect(page).toHaveURL(/\/login\?redirect=%2Fsettings%2Fadmin%2Fusers$/, {
    timeout: APP_LOAD_TIMEOUT,
  });
  await signIn(page, { email: 'admin@example.com' }, 'adminadmin');
  await expect(page.getByRole('list', { name: 'Users' })).toBeVisible({
    timeout: APP_LOAD_TIMEOUT,
  });
});

test('the protocol gate refuses other clients with 426 @api', async ({ playwright, baseURL }) => {
  // Its own client, without the header every other test's requests carry.
  const request = await playwright.request.newContext({ baseURL, extraHTTPHeaders: {} });
  for (const headers of [
    {},
    { [API_PROTOCOL_HEADER]: String(API_PROTOCOL_VERSION + 1) },
    { [API_PROTOCOL_HEADER]: 'one' },
  ]) {
    const response = await request.patch('/api/bar', { headers, data: { timeZone: 'UTC' } });
    expect(response.status()).toBe(426);
    expect(await response.json()).toMatchObject({ code: 'INCOMPATIBLE_PROTOCOL' });
  }
  const supported = await request.patch('/api/bar', {
    headers: { [API_PROTOCOL_HEADER]: String(API_PROTOCOL_VERSION) },
    data: { timeZone: 'UTC' },
  });
  expect(supported.status()).toBe(401);
  // Signing in and asking which protocols are supported need no header.
  expect((await request.get('/api/compatibility')).ok()).toBeTruthy();
  expect((await request.get('/api/health')).ok()).toBeTruthy();
  await request.dispose();
});
