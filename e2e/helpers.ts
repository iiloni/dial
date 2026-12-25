import { z } from 'zod';
import { TIME_ZONE_HEADER } from '../packages/shared/src/bars.ts';
import {
  type APIRequestContext,
  type APIResponse,
  expect,
  type Locator,
  type Page,
  test,
} from './fixtures';

// Signing in reloads the page. The dev server sends the app unbundled, so on a busy machine
// that load far outlasts the default five seconds.
export const APP_LOAD_TIMEOUT = 30_000;

const signUpResponse = z.object({
  user: z.object({ id: z.string(), name: z.string(), email: z.string() }),
});

export const origin = () => new URL(test.info().project.use.baseURL ?? '').origin;
export const freshEmail = () => `e2e-${crypto.randomUUID()}@example.com`;

/**
 * The bearer token of the session a sign-in or sign-up response opened. The `token` in its
 * body is the bare session token, which the API does not take: only this signed one.
 */
export function bearerToken(response: APIResponse) {
  const token = response.headers()['set-auth-token'];
  expect(token).toBeTruthy();
  return token as string;
}

/** Makes an account through the API and returns what a request as that user needs. */
export async function createAccount(request: APIRequestContext, timeZone = 'UTC') {
  const email = freshEmail();
  const response = await request.post('/api/auth/sign-up/email', {
    headers: { Origin: origin(), [TIME_ZONE_HEADER]: timeZone },
    data: { email, name: '', password: 'password123' },
  });
  expect(response.ok()).toBeTruthy();
  const { user } = signUpResponse.parse(await response.json());
  const token = bearerToken(response);
  return { email, user, token, timeZone, headers: { Authorization: `Bearer ${token}` } };
}

export type TestAccount = Awaited<ReturnType<typeof createAccount>>;

/** The page is the account's: the header names it. */
export async function expectPageOf(page: Page, account: TestAccount) {
  const name = account.user.name || account.email;
  await expect(page.getByRole('button', { name: `Account: ${name}`, exact: true })).toBeVisible({
    timeout: APP_LOAD_TIMEOUT,
  });
}

/** Opens the page with only this account's session on the device, stored as the app stores one. */
async function openAs(page: Page, account: TestAccount, path: string) {
  const context = page.context();
  await context.setStorageState({
    // The form's request leaves the session cookie in the browser too.
    cookies: await context.cookies(),
    origins: [
      {
        origin: origin(),
        localStorage: [
          { name: 'dial-auth-token', value: account.token },
          { name: 'dial-user', value: JSON.stringify(account.user) },
        ],
      },
    ],
  });
  await page.goto(path);
}

/**
 * Signs up a fresh user. The account is made through the API, which takes one page load where
 * the form takes two. `auth.spec.ts` covers the form.
 */
export async function signUp(page: Page, timeZone?: string) {
  const account = await createAccount(page.request, timeZone);
  await openAs(page, account, '/');
  await expectPageOf(page, account);
  return account;
}

/** The headers of a request as the seeded admin. */
export async function adminHeaders(request: APIRequestContext) {
  const response = await request.post('/api/auth/sign-in/email', {
    headers: { Origin: origin() },
    data: { email: 'admin@example.com', password: 'adminadmin' },
  });
  expect(response.ok()).toBeTruthy();
  return { Authorization: `Bearer ${bearerToken(response)}` };
}

/** Signs an account in from the sign-in page, which must be showing. */
export async function signIn(
  page: Page,
  account: Pick<TestAccount, 'email'>,
  password = 'password123',
) {
  await page.getByLabel('Email').fill(account.email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

/** The list of the device's accounts (Throw's ADR 0016), behind the header's avatar. */
export async function openAccounts(page: Page) {
  await page.getByRole('button', { name: /^Account: / }).click();
  const list = page.getByRole('dialog').getByRole('list', { name: 'Accounts' });
  await expect(list).toBeVisible();
  return list;
}

/** Signs another account in from the list's "Add account", beside the one in use. */
export async function addAccount(page: Page, timeZone?: string) {
  const account = await createAccount(page.request, timeZone);
  await openAccounts(page);
  await page.getByRole('link', { name: 'Add account' }).click();
  await expect(page.getByRole('button', { name: /^Back to / })).toBeVisible({
    timeout: APP_LOAD_TIMEOUT,
  });
  await signIn(page, account);
  await expectPageOf(page, account);
  return account;
}

export async function switchAccount(page: Page, account: TestAccount) {
  const list = await openAccounts(page);
  await list.getByRole('button', { name: account.email, exact: true }).click();
}

export async function signOutAccount(
  page: Page,
  account: Pick<TestAccount, 'email'>,
  name = account.email,
) {
  const list = await openAccounts(page);
  await list.getByRole('button', { name: `Sign out ${account.email}`, exact: true }).click();
  const confirm = page.getByRole('dialog', { name: `Sign out ${name}?` });
  await confirm.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(confirm).toBeHidden({ timeout: APP_LOAD_TIMEOUT });
}

/** Opens a page of Settings from the header, by the list beside it or a phone's dock. */
export async function openSettings(page: Page, name: string) {
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  const link = page
    .getByRole('navigation', { name: 'Settings pages' })
    .getByRole('link', { name, exact: true });
  const picker = page.getByRole('button', { name: /^Settings page/ });
  await expect(link.or(picker)).toBeVisible();
  if (await picker.isVisible()) {
    await picker.click();
    await page
      .getByRole('navigation', { name: 'Settings pages' })
      .getByRole('button', { name, exact: true })
      .click();
  } else await link.click();
}

/** Waits for an element to stop moving. */
export async function settled(target: Locator) {
  let last = '';
  for (;;) {
    const box = await target.boundingBox();
    const now = JSON.stringify(box);
    if (box && now === last) return box;
    last = now;
    await target.page().waitForTimeout(100);
  }
}
