import { expect, type Page, type Request, type Route, test } from './fixtures';
import {
  APP_LOAD_TIMEOUT,
  type CollectionId,
  changeSettings,
  endSession,
  expectBarOf,
  expectServer,
  expectStored,
  moveBar,
  queuedCount,
  SYNC_TIMEOUT,
  signedOut,
  signIn,
  signUpAtBar,
  syncStatus,
  zoneShown,
} from './helpers';
import { endOpenRequests } from './server-connection';

// Something in front of the server can answer 401, which says nothing about the session
// (docs/sync.md, "Whose 401 it is"). `blocked-changes.spec.ts` has the changes that one refuses.

const signInPage = {
  status: 401,
  contentType: 'text/html',
  headers: { 'WWW-Authenticate': 'Bearer' },
  body: '<html><h1>401 Authorization Required</h1></html>',
};

for (const [what, url] of [
  ['the shapes, though the check gets through,', '**/api/shapes/**'],
  // Version discovery is then answered before the app has heard from the server at all.
  ['everything', '**/api/**'],
] as const) {
  test(`an app that opens while a proxy refuses ${what} is offline with its rows`, async ({
    page,
  }) => {
    test.slow();
    const account = await signUpAtBar(page, 'Europe/Lisbon');
    await expectStored(page, 'bars', [{ timeZone: 'Europe/Lisbon' }]);
    let refusing = true;
    let refused = 0;
    await page.route(url, (route) => {
      if (!refusing) return route.fallback();
      refused += 1;
      return route.fulfill(signInPage);
    });
    await page.reload();
    await expect(syncStatus(page)).toHaveText('Offline', { timeout: APP_LOAD_TIMEOUT });
    await expect(zoneShown(page, 'Europe/Lisbon')).toBeVisible();
    // It goes on asking, and stays so.
    const before = refused;
    await expect.poll(() => refused, { timeout: 30_000 }).toBeGreaterThan(before + 5);
    await expect(syncStatus(page)).toHaveText('Offline');
    await expect(signedOut(page)).toHaveCount(0);

    refusing = false;
    await expect(syncStatus(page)).toHaveCount(0, { timeout: SYNC_TIMEOUT });
    await moveBar(page, 'Asia/Tokyo');
    await expectServer(page, account, 'bars', { timeZone: 'Asia/Tokyo' });
  });
}

/**
 * Keeps the device from saying how far it has any of the account's rows, as a very slow one does, until
 * released: another page holds the locks that this takes (`saveInOrder` in `lib/localStore.ts`).
 */
async function silenceDevice(page: Page, userId: string) {
  const holder = await page.context().newPage();
  await holder.goto('/api/health');
  const collections: CollectionId[] = [
    'bars',
    'userSettings',
    'grinders',
    'burrZeroEvents',
    'brewers',
    'coffees',
    'bags',
    'freezeIntervals',
    'brewLogs',
    'caffeineEntries',
  ];
  await holder.evaluate(
    (names) =>
      Promise.all(
        names.map(
          (name) =>
            new Promise<void>((held) => {
              void navigator.locks.request(name, () => {
                held();
                return new Promise(() => {});
              });
            }),
        ),
      ),
    collections.map((collection) => `dial-${userId}:${collection}:save`),
  );
  // Closing the page lets go of the locks.
  return () => holder.close();
}

test('a slow device shows its own rows in the end while a proxy refuses the shapes', async ({
  page,
}) => {
  test.slow();
  const account = await signUpAtBar(page, 'Europe/Lisbon');
  await expectStored(page, 'bars', [{ timeZone: 'Europe/Lisbon' }]);
  let refusing = true;
  await page.route('**/api/shapes/**', (route) =>
    refusing ? route.fulfill(signInPage) : route.fallback(),
  );
  const release = await silenceDevice(page, account.user.id);
  await page.reload();
  // Ten seconds in, the page asks whether the server gives the rows instead.
  await expect(syncStatus(page)).toHaveText('Offline', { timeout: APP_LOAD_TIMEOUT });
  await expect(zoneShown(page, 'Europe/Lisbon')).toHaveCount(0);
  await release();
  await expect(zoneShown(page, 'Europe/Lisbon')).toBeVisible();
  await expect(syncStatus(page)).toHaveText('Offline');

  refusing = false;
  await expect(syncStatus(page)).toHaveCount(0, { timeout: SYNC_TIMEOUT });
  await moveBar(page, 'Asia/Tokyo');
  await expectServer(page, account, 'bars', { timeZone: 'Asia/Tokyo' });
});

test('a slow device’s page takes its rows from the server where no proxy refuses them', async ({
  page,
}) => {
  test.slow();
  const account = await signUpAtBar(page, 'Europe/Lisbon');
  await expectStored(page, 'bars', [{ timeZone: 'Europe/Lisbon' }]);
  const release = await silenceDevice(page, account.user.id);
  await page.reload();
  await expect(zoneShown(page, 'Europe/Lisbon')).toBeVisible({ timeout: APP_LOAD_TIMEOUT });
  await expect(syncStatus(page)).toHaveCount(0);
  await release();
});

test('an app is online again soon after a proxy lets its shapes through, though nothing changes', async ({
  page,
}) => {
  test.slow();
  const shapeOf = (request: Request) =>
    new URL(request.url()).pathname.match(/\/api\/shapes\/([\w-]+)/)?.[1];
  const shapes = new Set<string>();
  page.on('request', (request) => {
    const shape = shapeOf(request);
    if (shape) shapes.add(shape);
  });
  await expectBarOf(page, await signUpAtBar(page, 'Europe/Lisbon'));
  expect(shapes).toContain('bags');
  let passing: 'none' | 'all but bags' | 'all' = 'none';
  let bagsRefused = 0;
  const refused = new Set<string | undefined>();
  await page.route('**/api/shapes/**', (route) => {
    const shape = shapeOf(route.request());
    const isBags = shape === 'bags';
    // The server answers no request for a shape in which nothing changes, for some 20 seconds. In
    // development it is not asked to hold one, so here none is ever answered.
    if (passing === 'all' || (passing === 'all but bags' && !isBags)) return;
    refused.add(shape);
    if (isBags) bagsRefused += 1;
    return route.fulfill(signInPage);
  });
  await endOpenRequests(page);
  await expect(syncStatus(page)).toHaveText('Offline', { timeout: SYNC_TIMEOUT });
  await expect.poll(() => bagsRefused, { timeout: 30_000 }).toBeGreaterThan(0);
  // One that has only lost its connection would keep the app offline until the server answers it.
  await expect
    .poll(() => [...shapes].filter((shape) => !refused.has(shape)), { timeout: SYNC_TIMEOUT })
    .toEqual([]);

  passing = 'all but bags';
  const before = bagsRefused;
  await expect.poll(() => bagsRefused, { timeout: 60_000 }).toBeGreaterThan(before + 2);
  await expect(syncStatus(page)).toHaveText('Offline');

  // The shapes wait at most ten seconds between tries, and two more tell that one is held.
  passing = 'all';
  await expect(syncStatus(page)).toHaveCount(0, { timeout: 18_000 });
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('a session that has ended is noticed behind a proxy with a 401 page of its own', async ({
  page,
}) => {
  const account = await signUpAtBar(page, 'Europe/Lisbon');
  await expectBarOf(page, account);
  const putPageOver = async (route: Route) => {
    const response = await route.fetch();
    await (response.status() === 401 ? route.fulfill(signInPage) : route.fulfill({ response }));
  };
  await page.route('**/api/**', putPageOver);
  await endSession(page.request, account);
  await changeSettings(page, { caffeineDailyLimitMg: 300 });
  await expect(signedOut(page)).toBeVisible({ timeout: SYNC_TIMEOUT });
  await expect(syncStatus(page)).toHaveText('Signed out · 1 unsaved');
  expect(await queuedCount(page, account)).toBe(1);
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('the admin pages wait for a proxy that asks for a sign-in, rather than close', async ({
  page,
}) => {
  await page.goto('/login');
  await signIn(page, { email: 'admin@example.com' }, 'adminadmin');
  await expect(page).not.toHaveURL(/login/, { timeout: APP_LOAD_TIMEOUT });
  let refusing = true;
  await page.route(/\/api\/(admin|auth)\//, (route) =>
    refusing ? route.fulfill(signInPage) : route.fallback(),
  );
  await page.goto('/settings/admin/users');
  await expect(page.getByText('Connect to the server to open the admin pages.')).toBeVisible({
    timeout: APP_LOAD_TIMEOUT,
  });
  refusing = false;
  const users = page.getByRole('list', { name: 'Users' });
  await expect(users.getByRole('listitem').first()).toBeVisible({ timeout: APP_LOAD_TIMEOUT });

  // Once open, they stay so.
  refusing = true;
  const asked = page.waitForResponse('**/api/auth/get-session**');
  await page.evaluate(async () => {
    const { authClient } = await import(/* @vite-ignore */ '/src/lib/auth.ts');
    authClient.$store.notify('$sessionSignal');
  });
  expect((await asked).status()).toBe(401);
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(/\/settings\/admin\/users$/);
  await expect(users).toBeVisible();
});
