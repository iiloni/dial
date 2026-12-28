import type { BackupOverview } from '../packages/shared/src/backups.ts';
import { type APIRequestContext, type Browser, expect, type Page, test } from './fixtures';
import {
  APP_LOAD_TIMEOUT,
  adminHeaders,
  BAR_SETTINGS,
  type CollectionId,
  changeSettings,
  createAccount,
  disconnect,
  expectAgreement,
  expectPageOf,
  moveBar,
  newSession,
  openSignedOut,
  origin,
  queuedCount,
  ShapeDropped,
  SYNC_TIMEOUT,
  serverRows,
  shownRows,
  signIn,
  syncStatus,
  type TestAccount,
  takenCount,
} from './helpers';
import { endOpenRequests } from './server-connection';

// What a restore does to devices that hold newer rows and changes of their own (docs/backups.md).

const COLLECTIONS = [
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
] as const satisfies readonly CollectionId[];

type Everything = Record<string, Record<string, unknown>[]>;

async function onServer(request: APIRequestContext, account: TestAccount) {
  const rows: Everything = {};
  for (const collection of COLLECTIONS) {
    const found = await serverRows(request, account, collection);
    rows[collection] = found.sort((a, b) => (String(a.id) < String(b.id) ? -1 : 1));
  }
  return rows;
}

const names = async (page: Page) =>
  (await shownRows(page, 'grinders')).map(({ name }) => name as string).sort();

const addGrinder = (page: Page, name: string) =>
  page.evaluate(async (name) => {
    const { addGrinder } = await import(/* @vite-ignore */ '/src/lib/grinders.ts');
    addGrinder({ name, scaleMin: 0, scaleMax: 40, scaleStep: 0.5 });
  }, name);

const renameGrinder = (page: Page, name: string, to: string) =>
  page.evaluate(
    async ([name, to]) => {
      const { grinders } = await import(/* @vite-ignore */ '/src/lib/synced/grinders.ts');
      const { updateGrinder } = await import(/* @vite-ignore */ '/src/lib/grinders.ts');
      const row = [...grinders.values()].find((each: { name: string }) => each.name === name);
      updateGrinder(row.id, { name: to });
    },
    [name, to] as const,
  );

/** Another browser with the account signed in, in a session of its own. */
async function openDevice(browser: Browser, request: APIRequestContext, account: TestAccount) {
  const { token } = await newSession(request, account);
  const localStorage = [
    { name: 'dial-auth-token', value: token },
    { name: 'dial-user', value: JSON.stringify(account.user) },
  ];
  const context = await browser.newContext({
    storageState: { cookies: [], origins: [{ origin: origin(), localStorage }] },
  });
  const page = await context.newPage();
  await page.goto(BAR_SETTINGS);
  await expectPageOf(page, account);
  return page;
}

async function signInAgain(page: Page, account: TestAccount) {
  await (await openSignedOut(page)).getByRole('button', { name: 'Sign in again' }).click();
  await expect(page).toHaveURL(/\/login\?redirect=/, { timeout: APP_LOAD_TIMEOUT });
  await signIn(page, account);
  await expectPageOf(page, account);
}

/** Closes the app and opens it again, as it was left. */
async function reopen(page: Page) {
  const context = page.context();
  await page.close();
  const next = await context.newPage();
  await next.goto(BAR_SETTINGS);
  return next;
}

test('after a restore every device agrees with the server, and queued changes are not lost @alone', async ({
  browser,
  request,
}) => {
  test.setTimeout(240_000);
  const admin = { headers: await adminHeaders(request) };
  /** What the server says of its backups once it is done with what it is doing. */
  const overview = async () => {
    let answer: BackupOverview | undefined;
    await expect(async () => {
      const response = await request.get('/api/admin/backups', admin);
      expect(response.status()).toBe(200);
      answer = (await response.json()) as BackupOverview;
      expect(answer.running).toBeNull();
    }).toPass({ timeout: 60_000 });
    return answer!;
  };
  let account = await createAccount(request);
  const open = () => openDevice(browser, request, account);
  let [online, queued, asleep, taken] = await Promise.all([open(), open(), open(), open()]);
  const devices = () => [online, queued, asleep, taken];

  await moveBar(online, 'Asia/Tokyo');
  await changeSettings(online, { caffeineDailyLimitMg: 300 });
  await addGrinder(online, 'Kept');
  await expectAgreement(online, account, COLLECTIONS);
  await expect(syncStatus(online)).toHaveCount(0);

  expect((await request.post('/api/admin/backups', { ...admin, data: {} })).status()).toBe(202);
  const backup = (await overview()).lastBackup!.name!;
  const then = await onServer(request, account);
  expect(then.grinders).toHaveLength(1);

  // Every device goes on past the backup.
  await moveBar(online, 'Asia/Seoul');
  await changeSettings(online, { caffeineDailyLimitMg: 200 });
  await renameGrinder(online, 'Kept', 'Renamed since');
  await addGrinder(online, 'Added since');
  await expect(syncStatus(online)).toHaveCount(0);
  for (const page of devices()) await expectAgreement(page, account, COLLECTIONS);
  // Streamed rows are shown before they are stored.
  await queued.waitForTimeout(3000);

  // One goes offline, and queues changes to what the backup has and what it does not.
  const reconnect = await disconnect(queued.context());
  await moveBar(queued, 'America/New_York');
  await addGrinder(queued, 'Made offline');
  await renameGrinder(queued, 'Added since', 'Edited offline');
  queued = await reopen(queued);
  // A page shows what it has queued a moment before the rows it had stored.
  await expect
    .poll(() => names(queued), { timeout: APP_LOAD_TIMEOUT })
    .toEqual(['Edited offline', 'Made offline', 'Renamed since']);
  // One is closed.
  const closed = asleep.context();
  await asleep.close();
  // The server took a change of one that never saw it stream back.
  await taken.context().route('**/api/shapes/**', (route) => route.abort('connectionrefused'));
  await endOpenRequests(taken.context());
  await changeSettings(taken, { caffeineDailyLimitMg: 100 });
  await expect
    .poll(async () => (await onServer(request, account)).userSettings, { timeout: SYNC_TIMEOUT })
    .toEqual([expect.objectContaining({ caffeineDailyLimitMg: 100 })]);
  // It is right to say "Offline" without its shapes. Its outbox tells that nothing is left to send,
  // also for the page that opens next.
  await expect
    .poll(async () => ({
      queued: await queuedCount(taken, account),
      taken: await takenCount(taken, account),
    }))
    .toEqual({ queued: 0, taken: 1 });
  const shapesOfTaken = taken.context();
  await taken.close();

  const restoring = await request.post(`/api/admin/backups/${backup}/restore`, admin);
  expect(restoring.status()).toBe(202);
  // It keeps the session of the admin who asked. Nobody else has one.
  const { lastRestore } = await overview();
  expect(lastRestore).toMatchObject({ name: backup, error: null });
  account = await newSession(request, account);
  // Electric may not have got to the restored rows yet (docs/code/backups.md). Any other error than
  // a dropped shape's still fails the test at once.
  const once = () =>
    onServer(request, account).catch((error: unknown) => {
      if (error instanceof ShapeDropped) return error.message;
      throw error;
    });
  await expect.poll(once, { timeout: SYNC_TIMEOUT }).toEqual(then);

  // The page that was open all along.
  await signInAgain(online, account);
  await expectAgreement(online, account, COLLECTIONS);
  expect(await names(online)).toEqual(['Kept']);

  // The one that was closed shows what it had until it is signed in.
  asleep = await closed.newPage();
  await asleep.goto(BAR_SETTINGS);
  await signInAgain(asleep, account);
  await expectAgreement(asleep, account, COLLECTIONS);
  expect(await names(asleep)).toEqual(['Kept']);

  // A change from before the restore that the server had taken went with the rest.
  await shapesOfTaken.unrouteAll();
  taken = await shapesOfTaken.newPage();
  await taken.goto(BAR_SETTINGS);
  await signInAgain(taken, account);
  await expectAgreement(taken, account, COLLECTIONS);
  expect(await shownRows(taken, 'userSettings')).toMatchObject([{ caffeineDailyLimitMg: 300 }]);
  expect(await onServer(request, account)).toEqual(then);

  // What was queued reaches the restored server. The change to a row it no longer has cannot, and
  // the device says so.
  await reconnect();
  const refused = queued.getByText('A change could not be saved');
  const told = expect(refused).toBeVisible({ timeout: 120_000 });
  await signInAgain(queued, account);
  await told;
  await expect(syncStatus(queued)).toHaveCount(0, { timeout: SYNC_TIMEOUT });
  for (const page of devices()) {
    await expectAgreement(page, account, COLLECTIONS);
    expect(await names(page)).toEqual(['Kept', 'Made offline']);
    expect(await shownRows(page, 'bars')).toMatchObject([{ timeZone: 'America/New_York' }]);
  }
  // Also after another restart, from what each has saved.
  for (const page of devices()) {
    const again = await reopen(page);
    await expectAgreement(again, account, COLLECTIONS);
    await again.context().close();
  }

  for (const name of [backup, lastRestore!.safetyBackup!]) {
    expect((await request.delete(`/api/admin/backups/${name}`, admin)).status()).toBe(200);
  }
});
