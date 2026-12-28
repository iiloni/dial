import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { z } from 'zod';
import { TIME_ZONE_HEADER } from '../packages/shared/src/bars.ts';
import type { Mode } from '../packages/shared/src/lists.ts';
import { parseTimestamptz } from '../packages/shared/src/sync.ts';
import type { UpdateUserSettings } from '../packages/shared/src/userSettings.ts';
import {
  type APIRequestContext,
  type APIResponse,
  type BrowserContext,
  expect,
  type Locator,
  type Page,
  test,
} from './fixtures';
import { endOpenRequests } from './server-connection';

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

/**
 * Makes an account through the API and returns what a request as that user needs. It has chosen a
 * mode, or the first-run question would cover every page. With `null` it is asked.
 */
export async function createAccount(
  request: APIRequestContext,
  timeZone = 'UTC',
  mode: Mode | null = 'streamlined',
) {
  const email = freshEmail();
  const response = await request.post('/api/auth/sign-up/email', {
    headers: { Origin: origin(), [TIME_ZONE_HEADER]: timeZone },
    data: { email, name: '', password: 'password123' },
  });
  expect(response.ok()).toBeTruthy();
  const { user } = signUpResponse.parse(await response.json());
  const token = bearerToken(response);
  const headers = { Authorization: `Bearer ${token}` };
  if (mode) {
    const chosen = await request.patch('/api/user-settings', { headers, data: { mode } });
    expect(chosen.ok()).toBeTruthy();
  }
  return { email, user, token, timeZone, headers };
}

/** Answers what a new account is asked first (docs/spec.md, "First run"). */
export async function chooseMode(page: Page, mode: 'Guided' | 'Streamlined' = 'Streamlined') {
  const question = page.getByRole('dialog', { name: 'How do you want to use Dial?' });
  await question.getByRole('button', { name: mode }).click({ timeout: APP_LOAD_TIMEOUT });
  await expect(question).toHaveCount(0);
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
export async function openAs(page: Page, account: TestAccount, path: string) {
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
export async function signUp(page: Page, timeZone?: string, path = '/') {
  const account = await createAccount(page.request, timeZone);
  await openAs(page, account, path);
  await expectPageOf(page, account);
  return account;
}

/** The page of Settings that shows the bar's zone, which tests of sync watch. */
export const BAR_SETTINGS = '/settings/bar';
export const signUpAtBar = (page: Page, timeZone?: string) => signUp(page, timeZone, BAR_SETTINGS);

/** The bar's time zone where a page shows it. The device's own is in a row below it. */
export const zoneShown = (page: Page, zone: string) =>
  page
    .locator('section', { hasText: /^Time zone/ })
    .locator('p')
    .first()
    // With its offset, which changes with daylight saving.
    .filter({ hasText: new RegExp(`^${zone.replaceAll('_', ' ')} \\(GMT[^)]*\\)$`) });

/**
 * The page is the account's and shows its rows: the zone it signed up with, or a later one. It
 * opens the page of Settings with the zone unless that is open, without loading anything again.
 */
export async function expectBarOf(page: Page, account: TestAccount, zone = account.timeZone) {
  await expectPageOf(page, account);
  if (!new URL(page.url()).pathname.endsWith(BAR_SETTINGS))
    await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(zoneShown(page, zone)).toBeVisible({ timeout: APP_LOAD_TIMEOUT });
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

/** What says that an account is signing out, to every tab. */
export const signOutMark = ({ user }: TestAccount) => `dial-account-removed:${user.id}`;

/**
 * Has a tab of its own begin to sign the account out in every tab, and get no further. Closing the
 * tab calls that off, as for one that a user closes meanwhile.
 */
export async function beginSignOut(page: Page, account: TestAccount) {
  const mark = signOutMark(account);
  const tab = await page.context().newPage();
  await tab.goto('/api/health');
  await tab.evaluate(async (mark) => {
    await new Promise<void>((resolve) => {
      void navigator.locks.request(`${mark}:running`, () => {
        resolve();
        return new Promise(() => {});
      });
    });
    localStorage.setItem(mark, 'true');
  }, mark);
  await page.waitForFunction((mark) => localStorage.getItem(mark) === 'true', mark);
  return { callOff: () => tab.close() };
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

/** Ends an account's session on the server, as an admin's password reset does. */
export async function endSession(request: APIRequestContext, account: TestAccount) {
  const ended = await request.post('/api/auth/sign-out', {
    headers: { ...account.headers, Origin: origin() },
    data: {},
  });
  expect(ended.ok()).toBeTruthy();
}

/** The account with a session of its own, whatever becomes of the one it had. */
export async function newSession(request: APIRequestContext, account: TestAccount) {
  const response = await request.post('/api/auth/sign-in/email', {
    headers: { Origin: origin() },
    data: { email: account.email, password: 'password123' },
  });
  expect(response.ok()).toBeTruthy();
  const token = bearerToken(response);
  return { ...account, token, headers: { Authorization: `Bearer ${token}` } };
}

/** What a browser keeps for accounts: the names of its databases, whichever kind. */
export const keptData = (page: Page) =>
  page.evaluate(async () => {
    const names: string[] = [];
    const root = await navigator.storage.getDirectory();
    for await (const name of root.keys()) names.push(name);
    for (const { name } of await indexedDB.databases()) names.push(name ?? '');
    return names.filter((name) => name.startsWith('dial-')).sort();
  });

/** Long enough for a queued write to be retried and streamed back. */
export const SYNC_TIMEOUT = 45_000;

/** A collection's id, which is its shape's name too. */
export type CollectionId =
  | 'bars'
  | 'userSettings'
  | 'grinders'
  | 'burrZeroEvents'
  | 'brewers'
  | 'coffees'
  | 'bags'
  | 'freezeIntervals'
  | 'brewLogs'
  | 'caffeineEntries';
type Row = Record<string, unknown>;

/** Moves the page's bar to a zone, through the code its controls use, once it has the bar. */
export const moveBar = (page: Page, zone: string) =>
  page.evaluate(async (zone) => {
    const { bars } = await import(/* @vite-ignore */ '/src/lib/synced/bars.ts');
    const { setBarTimeZone } = await import(/* @vite-ignore */ '/src/lib/bars.ts');
    while (bars.size === 0) await new Promise((resolve) => setTimeout(resolve, 50));
    setBarTimeZone([...bars.keys()][0], zone);
  }, zone);

/** Changes some of the user's settings, through the code their controls use. */
export const changeSettings = (page: Page, changes: UpdateUserSettings) =>
  page.evaluate(async (changes) => {
    const { updateUserSettings } = await import(/* @vite-ignore */ '/src/lib/userSettings.ts');
    updateUserSettings(changes);
  }, changes);

/** A collection's rows as a page has them, unsent changes included. */
export const shownRows = (page: Page, collection: CollectionId) =>
  page.evaluate(async (id) => {
    const { syncedCollections } = await import(/* @vite-ignore */ '/src/lib/syncedCollection.ts');
    // Each comes with a module of its own, which a page that has just opened may still be loading.
    while (!syncedCollections.has(id)) await new Promise((resolve) => setTimeout(resolve, 50));
    const rows = [...syncedCollections.get(id).collection.values()] as Record<string, unknown>[];
    return rows.map((row) =>
      Object.fromEntries(Object.entries(row).filter(([field]) => !field.startsWith('$'))),
    );
  }, collection);

/** Waits until a page has these fields in a collection's only row. */
export const expectShown = (page: Page, collection: CollectionId, fields: Row) =>
  expect
    .poll(() => shownRows(page, collection), { timeout: SYNC_TIMEOUT })
    .toEqual([expect.objectContaining(fields)]);

/**
 * Waits until the device's database has these rows. A streamed row is shown before it is stored,
 * so going offline right after would test luck.
 */
export const expectStored = (page: Page, collection: CollectionId, rows: Row[]) =>
  expect
    .poll(
      () =>
        page.evaluate(async (id) => {
          const { syncedCollections } = await import(
            /* @vite-ignore */ '/src/lib/syncedCollection.ts'
          );
          const { adapter } = syncedCollections.get(id).collection.config.persistence;
          if (typeof adapter.scanRows !== 'function') return 'in memory only';
          const stored: { value: unknown }[] = await adapter.scanRows(id);
          return stored.map(({ value }) => value);
        }, collection),
      { timeout: APP_LOAD_TIMEOUT },
    )
    .toEqual(rows.map((row) => expect.objectContaining(row)));

const shapeMessages = z.array(
  z.object({
    key: z.string().optional(),
    value: z.record(z.string(), z.unknown()).optional(),
    headers: z.object({
      operation: z.string().optional(),
      txids: z.array(z.number()).optional(),
    }),
  }),
);
const shapeColumns = z.record(z.string(), z.object({ type: z.string() }));

/** Electric dropped the shape halfway through a read (409). A device starts over then. */
export class ShapeDropped extends Error {}

/** Everything a shape has streamed until now, and where its log goes on. */
export async function readShape(
  request: APIRequestContext,
  shape: string,
  account: Pick<TestAccount, 'headers'>,
  from?: { offset: string; handle: string },
) {
  const messages: z.infer<typeof shapeMessages> = [];
  let place = from ?? { offset: '-1', handle: '' };
  let columns: z.infer<typeof shapeColumns> = {};
  for (let reads = 0; reads < 50; reads++) {
    const { offset, handle } = place;
    const query = new URLSearchParams({ offset, ...(handle ? { handle } : {}) });
    const response = await request.get(`/api/shapes/${shape}?${query}`, {
      headers: account.headers,
    });
    if (response.status() === 409) throw new ShapeDropped(`GET /api/shapes/${shape} answered 409`);
    expect(response.ok(), `GET /api/shapes/${shape} answered ${response.status()}`).toBeTruthy();
    messages.push(...shapeMessages.parse(await response.json()));
    const headers = response.headers();
    place = {
      offset: headers['electric-offset'] ?? offset,
      handle: headers['electric-handle'] ?? handle,
    };
    if (headers['electric-schema'])
      columns = shapeColumns.parse(JSON.parse(headers['electric-schema']));
    if ('electric-up-to-date' in headers) return { messages, place, columns };
  }
  throw new Error(`The ${shape} shape never caught up`);
}

/** What a device has for a column's text, by the column's Postgres type. */
const parsers: Record<string, (value: string) => unknown> = {
  bool: (value) => value === 't' || value === 'true',
  int2: Number,
  int4: Number,
  float8: Number,
  json: (value) => JSON.parse(value),
  jsonb: (value) => JSON.parse(value),
  timestamptz: parseTimestamptz,
};

/** A collection's rows as the server streams them to an account, in the form a device has. */
export async function serverRows(
  request: APIRequestContext,
  account: Pick<TestAccount, 'headers'>,
  collection: CollectionId,
) {
  const rows = new Map<string, Row>();
  const { messages, columns } = await readShape(request, collection, account);
  for (const { key, value, headers } of messages) {
    if (!key) continue;
    if (headers.operation === 'delete') rows.delete(key);
    else rows.set(key, { ...rows.get(key), ...value });
  }
  // A device drops the bar, which is only there as part of the key.
  return [...rows.values()].map(({ bar_id: _, ...row }) =>
    Object.fromEntries(
      Object.entries(row).map(([column, value]) => {
        const field = column.replace(/_(.)/g, (_match, letter: string) => letter.toUpperCase());
        const parse = parsers[columns[column]?.type ?? ''];
        return [field, parse && value !== null ? parse(String(value)) : value];
      }),
    ),
  );
}

/** Waits until the server has these fields in an account's only row of a collection. */
export const expectServer = (
  page: Page,
  account: Pick<TestAccount, 'headers'>,
  collection: CollectionId,
  fields: Row,
) =>
  expect
    .poll(() => serverRows(page.request, account, collection), { timeout: SYNC_TIMEOUT })
    .toEqual([expect.objectContaining(fields)]);

const byId = (rows: Row[]) => rows.sort((a, b) => (String(a.id) < String(b.id) ? -1 : 1));

/** Waits until a page has exactly what the server has. */
export const expectAgreement = (
  page: Page,
  account: TestAccount,
  collections: readonly CollectionId[] = ['bars', 'userSettings'],
) =>
  expect(async () => {
    for (const collection of collections)
      expect(byId(await shownRows(page, collection)), collection).toEqual(
        byId(await serverRows(page.request, account, collection)),
      );
  }).toPass({ timeout: SYNC_TIMEOUT });

/**
 * The changes a device keeps that the server has taken (`lib/takenWrites.ts`), by key. `put` adds
 * some of its own.
 */
export const takenOnDevice = (page: Page, account: TestAccount, put?: Record<string, string>) =>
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
export const takenCount = async (page: Page, account: TestAccount) =>
  Object.keys(await takenOnDevice(page, account)).length;

/** How many changes wait in the device's outbox, where they outlive the page, to be sent. */
export const queuedCount = (page: Page, account: TestAccount) =>
  page.evaluate(async (id) => {
    const { countQueuedWrites } = await import(/* @vite-ignore */ '/src/lib/localStore.ts');
    return countQueuedWrites(id);
  }, account.user.id);

/** Runs a statement in this stack's database, for what no route of the server does. */
export async function sql(statement: string) {
  const run = promisify(execFile);
  const { stdout } = await run('./scripts/dev.sh', ['psql', '-At', '-c', statement]);
  return stdout.trim();
}

/**
 * What the page says about sync: nothing when all is well. While its shape requests are cut off it
 * says "Offline", also when every change is sent: wait for `queuedCount` then.
 */
export const syncStatus = (page: Page) => page.locator('[data-sync-indicator]').getByRole('status');

/** The page's word that the session has ended. */
export const signedOut = (page: Page) =>
  page.locator('[data-sync-indicator]').filter({ hasText: 'Signed out' });

/** Presses it, and returns what it then says, with its Sign in again. */
export async function openSignedOut(page: Page) {
  await signedOut(page).getByRole('button').click();
  const more = page.getByRole('dialog', { name: 'Signed out' });
  await expect(more).toBeVisible();
  return more;
}

/** Puts off the update the server requires, as a user who carries on offline does. */
export async function keepWorkingOffline(page: Page) {
  const prompt = page.getByRole('dialog', { name: 'Update required to sync' });
  await prompt
    .getByRole('button', { name: 'Keep working offline' })
    .click({ timeout: SYNC_TIMEOUT });
  await expect(prompt).toHaveCount(0);
}

/**
 * Cuts a browser off from the API, not from the app's own files: the tests have no
 * service worker to open the app without them. `scripts/production-offline.mjs` covers that.
 * Returns what connects it again.
 *
 * That keeps the route and lets requests through. Removing it would turn Chromium's request
 * interception off, which strands the requests a loading page has made meanwhile: a page that
 * had just navigated never gets its modules, and stays blank.
 */
export async function disconnect(
  context: BrowserContext,
  url: string | RegExp = '**/api/**',
  open: Page | BrowserContext = context,
) {
  let connected = false;
  await context.route(url, (route) =>
    connected ? route.fallback() : route.abort('connectionrefused'),
  );
  // A shape that is still being asked for would bring one more change. Those that cut off only
  // writes leave it open. `open` is for a context with a tab that is too busy to be told.
  if (typeof url === 'string' && /\/api\/(\*\*|shapes)/.test(url)) await endOpenRequests(open);
  return async () => {
    connected = true;
  };
}

/** The requests that write synced rows, and not those that read them or a session. */
export const WRITES = /\/api\/(?!auth\/|shapes\/|health|compatibility|invites)/;

/** The writes a browser sends, as `bar {"timeZone":"UTC"}`, with the token each is sent with. */
export function watchWrites(context: BrowserContext) {
  const writes: { what: string; token: string | undefined }[] = [];
  context.on('request', (request) => {
    const { pathname } = new URL(request.url());
    if (request.method() === 'GET' || !WRITES.test(pathname)) return;
    writes.push({
      what: `${pathname.replace('/api/', '')} ${request.postData() ?? ''}`,
      token: request.headers().authorization?.replace('Bearer ', ''),
    });
  });
  return writes;
}

/** A write of the bar's zone, as `watchWrites` names it. */
export const zoneWrite = (timeZone: string) => `bar ${JSON.stringify({ timeZone })}`;
export const settingsWrite = (changes: UpdateUserSettings) =>
  `user-settings ${JSON.stringify(changes)}`;

/**
 * Waits for an element to stop moving. Two equal looks are not enough: a busy machine can show the first
 * frame of an animation for longer than the time between them.
 */
export async function settled(target: Locator) {
  let last = '';
  for (;;) {
    const box = await target.boundingBox();
    const isAnimated = await target.evaluate((element) =>
      document.getAnimations().some(({ effect, playState }) => {
        const end = effect?.getComputedTiming().endTime;
        // Not what turns for ever, nor what follows a scroll, whose end is no time.
        return (
          playState === 'running' &&
          typeof end === 'number' &&
          Number.isFinite(end) &&
          (effect as KeyframeEffect).target?.contains(element)
        );
      }),
    );
    const now = JSON.stringify(box);
    if (box && !isAnimated && now === last) return box;
    last = now;
    await target.page().waitForTimeout(100);
  }
}

/** Inside the page, clear of what covers it, and at least 44 px each way. */
export async function expectReachable(page: Page, target: Locator, least = 44) {
  const box = await settled(target);
  const size = page.viewportSize() as { width: number; height: number };
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(size.width + 0.5);
  expect(box.y + box.height).toBeLessThanOrEqual(size.height + 0.5);
  expect(Math.round(box.width)).toBeGreaterThanOrEqual(least);
  expect(Math.round(box.height)).toBeGreaterThanOrEqual(least);
  // Nothing lies over its middle.
  await target.click({ trial: true });
}
