import { openBar } from './barStock';
import {
  type BrowserContext,
  expect,
  type Locator,
  type Page,
  type Request,
  test,
} from './fixtures';
import {
  addAccount,
  BAR_SETTINGS,
  type CollectionId,
  changeSettings,
  expectAgreement,
  expectBarOf,
  expectReachable,
  expectServer,
  moveBar,
  queuedCount,
  SYNC_TIMEOUT,
  serverRows,
  settingsWrite,
  shownRows,
  signUpAtBar,
  switchAccount,
  syncStatus,
  type TestAccount,
  WRITES,
  watchWrites,
  zoneShown,
  zoneWrite,
} from './helpers';
import { testEverySize } from './sizes';

// A proxy or firewall between a device and its server can refuse a change that the server would
// take. `lib/collections.test.ts` has the cases that need no browser, such as how often it is sent.

const COLLECTIONS = [
  'bars',
  'userSettings',
  'grinders',
  'brewers',
  'coffees',
  'bags',
  'freezeIntervals',
  'brewLogs',
  'caffeineEntries',
] as const satisfies readonly CollectionId[];

type Answer = { status: number; contentType: string; body: string };
const page403 = { status: 403, contentType: 'text/html', body: '<h1>403 Forbidden</h1>' };
/** That of a proxy or a network which wants a sign-in, and nothing about the session. */
const page401 = { status: 401, contentType: 'text/html', body: '<h1>401 Unauthorized</h1>' };
const page404 = { status: 404, contentType: 'text/plain', body: '404 page not found' };
const signInPage = { status: 200, contentType: 'text/html', body: '<h1>Room and name?</h1>' };

/** Has something in front of the server answer these requests, and returns what ends that. */
async function putInFront(
  context: BrowserContext,
  refuses: (request: Request) => boolean,
  answer: Answer = page403,
) {
  const refused: string[] = [];
  let ended = false;
  await context.route('**/api/**', (route) => {
    const request = route.request();
    if (ended || !refuses(request)) return route.fallback();
    refused.push(request.url());
    return route.fulfill(answer);
  });
  return {
    refused,
    /** The route stays: see `disconnect`. */
    end: () => {
      ended = true;
    },
  };
}
const isWrite = (request: Request) =>
  request.method() !== 'GET' && WRITES.test(new URL(request.url()).pathname);
/** Writes to a route, those with this in them. */
const writesTo =
  (route: string, having = '') =>
  (request: Request) =>
    isWrite(request) &&
    new URL(request.url()).pathname.startsWith(`/api/${route}`) &&
    (request.postData() ?? '').includes(having);

const indicator = (page: Page) => page.locator('[data-sync-indicator]').getByRole('button');
const says = (page: Page, words: string) =>
  expect(syncStatus(page)).toHaveText(words, { timeout: SYNC_TIMEOUT });
const isInSync = (page: Page) => expect(syncStatus(page)).toHaveCount(0, { timeout: SYNC_TIMEOUT });

/** Opens what the page says of a blocked change, and then the question about it. */
async function openQuestion(page: Page) {
  await indicator(page).click();
  const more = page.getByRole('dialog', { name: 'Blocked' });
  await more.getByRole('button', { name: 'Discard change…' }).click();
  const question = page.getByRole('alertdialog');
  await expect(question).toBeVisible();
  return question;
}
const press = (question: Locator, name: string) =>
  question.getByRole('button', { name, exact: true }).click();
async function discard(page: Page) {
  const question = await openQuestion(page);
  await press(question, 'Discard');
  await expect(question).toBeHidden();
}

const logBrew = (page: Page, bagId: string, brewerId: string, doseGrams: number) =>
  page.evaluate(
    async ([bagId, brewerId, doseGrams]) => {
      const { logBrew } = await import(/* @vite-ignore */ '/src/lib/brews.ts');
      return logBrew({
        bagId,
        brewerId,
        doseGrams,
        brewedAt: new Date().toISOString(),
      }) as string;
    },
    [bagId, brewerId, doseGrams] as const,
  );
const gramsIn = async (page: Page, bagId: string) =>
  (await shownRows(page, 'bags')).find(({ id }) => id === bagId)?.remainingWeightGrams;
const idsOf = async (page: Page, collection: CollectionId, field = 'id') =>
  (await shownRows(page, collection)).map((row) => row[field]);

/** The device and the server have the same, and nothing waits. */
async function agrees(page: Page, account: TestAccount) {
  await expect.poll(() => queuedCount(page, account), { timeout: SYNC_TIMEOUT }).toBe(0);
  await expectAgreement(page, account, COLLECTIONS);
  await isInSync(page);
}

for (const [what, answer] of [
  ['a 401', page401],
  ['a 403', page403],
  ['a 404', page404],
  ['a page of its own', signInPage],
] as const)
  test(`a change that a proxy answers with ${what} is blocked, kept, and sent once it gets through`, async ({
    page,
    context,
  }) => {
    const account = await signUpAtBar(page, 'Europe/Lisbon');
    await expectBarOf(page, account);
    const writes = watchWrites(context);
    const proxy = await putInFront(context, isWrite, answer);
    await moveBar(page, 'Asia/Tokyo');
    await says(page, 'Blocked · 1 unsaved');
    await changeSettings(page, { caffeineDailyLimitMg: 300 });
    await says(page, 'Blocked · 2 unsaved');

    await indicator(page).click();
    const more = page.getByRole('dialog', { name: 'Blocked' });
    await expect(more).toContainText('refuses your bar’s time zone.');
    await expect(more).toContainText('1 change waits behind it.');
    await page.keyboard.press('Escape');
    await expect(more).toBeHidden();

    const question = await openQuestion(page);
    await expect(question).toHaveAccessibleName('Discard your bar’s time zone?');
    await press(question, 'Keep it');
    await expect(question).toBeHidden();
    await expect(zoneShown(page, 'Asia/Tokyo')).toBeVisible();
    // Only the first is tried, and nothing is reported as lost.
    expect(new Set(writes.map(({ what }) => what))).toEqual(new Set([zoneWrite('Asia/Tokyo')]));
    await expect(page.getByText('A change could not be saved')).toHaveCount(0);

    proxy.end();
    await expectServer(page, account, 'bars', { timeZone: 'Asia/Tokyo' });
    await expectServer(page, account, 'userSettings', { caffeineDailyLimitMg: 300 });
    await agrees(page, account);
  });

test('a blocked change that is discarded is undone here, and the one behind it is sent', async ({
  page,
  context,
}) => {
  const account = await signUpAtBar(page, 'Europe/Lisbon');
  await expectBarOf(page, account);
  const proxy = await putInFront(context, writesTo('bar'));
  await moveBar(page, 'Asia/Tokyo');
  await changeSettings(page, { caffeineDailyLimitMg: 300 });
  await says(page, 'Blocked · 2 unsaved');

  // The question is not answered by a reload, and doesn't come back by itself.
  await openQuestion(page);
  await page.reload();
  await says(page, 'Blocked · 2 unsaved');
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(zoneShown(page, 'Asia/Tokyo')).toBeVisible();

  await discard(page);
  await expect(zoneShown(page, 'Europe/Lisbon')).toBeVisible();
  await expectServer(page, account, 'userSettings', { caffeineDailyLimitMg: 300 });
  await agrees(page, account);
  // It is gone for good: nothing sends it again, now or after a reload.
  const { length } = proxy.refused;
  await page.reload();
  await expectBarOf(page, account, 'Europe/Lisbon');
  await agrees(page, account);
  expect(proxy.refused).toHaveLength(length);
});

test('a discarded brew gives its coffee and caffeine back under the brews after it', async ({
  page,
  context,
}) => {
  const { account, ids, machine } = await openBar(page, [{ name: 'House Espresso' }]);
  const [bagId = ''] = ids;
  await agrees(page, account);
  await putInFront(context, writesTo('brews', '"doseGrams":18.5'));
  const first = await logBrew(page, bagId, machine, 18.5);
  const second = await logBrew(page, bagId, machine, 20);
  await says(page, 'Blocked · 2 unsaved');
  expect(await gramsIn(page, bagId)).toBe(211.5);
  // As the tab that finds them in its outbox has them, too.
  await page.reload();
  await says(page, 'Blocked · 2 unsaved');
  expect(await gramsIn(page, bagId)).toBe(211.5);

  const question = await openQuestion(page);
  await expect(question).toHaveAccessibleName('Discard the brew of House Espresso?');
  await press(question, 'Discard');
  await expect.poll(() => gramsIn(page, bagId)).toBe(230);
  expect(await idsOf(page, 'brewLogs')).toEqual([second]);
  await agrees(page, account);
  expect(await gramsIn(page, bagId)).toBe(230);
  expect(await idsOf(page, 'caffeineEntries', 'brewLogId')).toEqual([second]);
  expect(first).not.toBe(second);
});

test('a discarded coffee takes along the bag and the brew made from it, and nothing else', async ({
  page,
  context,
}) => {
  const { account, ids, machine } = await openBar(page, [{ name: 'Kenya' }]);
  const [kenya = ''] = ids;
  await agrees(page, account);
  await putInFront(context, writesTo('coffees'));
  const bagId = await page.evaluate(async () => {
    const { addCoffee } = await import(/* @vite-ignore */ '/src/lib/coffees.ts');
    const { addBag } = await import(/* @vite-ignore */ '/src/lib/bags.ts');
    return addBag({
      coffeeId: addCoffee({ name: 'Huila', roaster: 'Harbor' }),
      initialWeightGrams: 250,
      currency: 'EUR',
      openedDate: '2026-12-10',
    }) as string;
  });
  await logBrew(page, bagId, machine, 18);
  const kept = await logBrew(page, kenya, machine, 20);
  await says(page, 'Blocked · 4 unsaved');
  expect(await idsOf(page, 'coffees', 'name')).toHaveLength(2);

  const question = await openQuestion(page);
  await expect(question).toHaveAccessibleName('Discard the coffee Huila?');
  await expect(question).toContainText('with what you did since that needs it');
  await press(question, 'Discard');
  await agrees(page, account);
  expect(await idsOf(page, 'coffees', 'name')).toEqual(['Kenya']);
  expect(await idsOf(page, 'bags')).toEqual([kenya]);
  expect(await idsOf(page, 'brewLogs')).toEqual([kept]);
  expect(await idsOf(page, 'caffeineEntries', 'brewLogId')).toEqual([kept]);
  expect(await gramsIn(page, kenya)).toBe(230);
  await expect(page.getByText('A change could not be saved')).toHaveCount(0);
});

test('a discarded grinder leaves a brew the one it had, and a brew that comes back its bag', async ({
  page,
  context,
}) => {
  const { account, ids, grinderId } = await openBar(page, [
    { name: 'Kenya', pulled: 4.3 },
    { name: 'Huila' },
  ]);
  const [kenya = '', huila = ''] = ids;
  await agrees(page, account);
  const [brewId = ''] = (await idsOf(page, 'brewLogs')) as string[];
  const proxy = await putInFront(context, writesTo('grinders'));
  await page.evaluate(async (brewId) => {
    const { addGrinder } = await import(/* @vite-ignore */ '/src/lib/grinders.ts');
    const { updateBrew } = await import(/* @vite-ignore */ '/src/lib/brews.ts');
    const other = addGrinder({ name: 'DF64', scaleMin: 0, scaleMax: 10, scaleStep: 0.1 });
    updateBrew(brewId, { grinderId: other });
    updateBrew(brewId, { notes: 'Sweet' });
  }, brewId);
  await says(page, 'Blocked · 3 unsaved');
  expect(await idsOf(page, 'brewLogs', 'snapshotGrinderName')).toEqual(['DF64']);
  await discard(page);
  await agrees(page, account);
  const brew = { grinderId, snapshotGrinderName: 'Niche', notes: 'Sweet' };
  expect(await shownRows(page, 'brewLogs')).toMatchObject([brew]);
  proxy.end();

  // The server would not delete a bag of a brew that is there.
  await putInFront(context, writesTo('brews'));
  await page.evaluate(
    async ([brewId, kenya, huila]) => {
      const { deleteBrew } = await import(/* @vite-ignore */ '/src/lib/brews.ts');
      const { deleteBag } = await import(/* @vite-ignore */ '/src/lib/bags.ts');
      deleteBrew(brewId);
      deleteBag(kenya);
      deleteBag(huila);
    },
    [brewId, kenya, huila] as const,
  );
  await says(page, 'Blocked · 3 unsaved');
  await discard(page);
  await agrees(page, account);
  expect(await idsOf(page, 'bags')).toEqual([kenya]);
  expect(await shownRows(page, 'brewLogs')).toMatchObject([{ ...brew, deletedAt: null }]);
  await expect(page.getByText('A change could not be saved')).toHaveCount(0);
});

for (const [what, answer] of [
  ['a network that wants a sign-in first', signInPage],
  ['a proxy that asks for a sign-in with a 401', page401],
  ['a proxy whose server is away', page404],
] as const)
  test(`${what} is no block: the page is offline until it is over`, async ({ page, context }) => {
    const account = await signUpAtBar(page, 'Europe/Lisbon');
    await expectBarOf(page, account);
    const proxy = await putInFront(context, () => true, answer);
    await moveBar(page, 'Asia/Tokyo');
    await says(page, 'Offline · 1 unsaved');
    // The write itself is answered first where the page had just asked for the server.
    await page.waitForTimeout(3000);
    await says(page, 'Offline · 1 unsaved');
    await expect(page.getByText('A change could not be saved')).toHaveCount(0);
    proxy.end();
    await expectServer(page, account, 'bars', { timeZone: 'Asia/Tokyo' });
    await agrees(page, account);
  });

test('a second tab is told of a refusal, and takes a blocked change over with the outbox', async ({
  page,
  context,
}) => {
  const account = await signUpAtBar(page, 'Europe/Lisbon');
  await expectBarOf(page, account);
  const second = await context.newPage();
  await second.goto(BAR_SETTINGS);
  await expectBarOf(second, account);
  await putInFront(context, writesTo('bar'));
  await moveBar(page, 'Asia/Tokyo');
  await says(page, 'Blocked · 1 unsaved');

  // It keeps nothing, so there is nothing to discard.
  await moveBar(second, 'Asia/Seoul');
  await expect(
    second.getByText('Something between this device and your server refused it.'),
  ).toBeVisible({ timeout: SYNC_TIMEOUT });
  await expect(zoneShown(second, 'Europe/Lisbon')).toBeVisible();
  await expect(syncStatus(second)).toHaveCount(0);

  await page.close();
  await says(second, 'Blocked · 1 unsaved');
  await expect(zoneShown(second, 'Asia/Tokyo')).toBeVisible();
  await discard(second);
  await expect(zoneShown(second, 'Europe/Lisbon')).toBeVisible();
  await agrees(second, account);
  expect(await serverRows(second.request, account, 'bars')).toMatchObject([
    { timeZone: 'Europe/Lisbon' },
  ]);
});

test('a change is blocked in its own account alone', async ({ page, context }) => {
  const account = await signUpAtBar(page, 'Europe/Lisbon');
  await expectBarOf(page, account);
  const writes = watchWrites(context);
  await putInFront(context, writesTo('bar'));
  await moveBar(page, 'Asia/Tokyo');
  await says(page, 'Blocked · 1 unsaved');

  const other = await addAccount(page, 'Asia/Dubai');
  await changeSettings(page, { caffeineDailyLimitMg: 200 });
  await agrees(page, other);
  expect(writes.at(-1)?.what).toBe(settingsWrite({ caffeineDailyLimitMg: 200 }));
  expect(writes.at(-1)?.token).not.toBe(account.token);

  await switchAccount(page, account);
  await says(page, 'Blocked · 1 unsaved');
  await discard(page);
  await agrees(page, account);
  expect(await serverRows(page.request, other, 'bars')).toMatchObject([{ timeZone: 'Asia/Dubai' }]);
});

test('the question can be reached and answered by keyboard', async ({ page, context }) => {
  const account = await signUpAtBar(page, 'Europe/Lisbon');
  await expectBarOf(page, account);
  const proxy = await putInFront(context, writesTo('bar'));
  await moveBar(page, 'Asia/Tokyo');
  await says(page, 'Blocked · 1 unsaved');
  await indicator(page).focus();
  await page.keyboard.press('Enter');
  const button = page.getByRole('button', { name: 'Discard change…' });
  await expect(button).toBeFocused();
  await page.keyboard.press('Enter');
  const question = page.getByRole('alertdialog');
  await expect(question.getByRole('button', { name: 'Keep it' })).toBeFocused();
  // Until Radix has rendered once more, Escape still goes to the closing popover behind the question.
  // That is over when the popover is removed. It is hidden from roles long before, so count it.
  await expect(
    page.getByRole('button', { name: 'Discard change…', includeHidden: true }),
  ).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(question).toBeHidden();
  await expect(indicator(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(button).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(question).toBeVisible();
  // It gets through before there is an answer, so there is nothing left to ask.
  proxy.end();
  await expect(question).toBeHidden({ timeout: SYNC_TIMEOUT });
  await expectServer(page, account, 'bars', { timeZone: 'Asia/Tokyo' });
  await agrees(page, account);
});

testEverySize('What is blocked, and the question about it, are', {
  open: async (page) => {
    const { account, ids, machine } = await openBar(page, [{ name: 'House Espresso' }]);
    await agrees(page, account);
    await putInFront(page.context(), isWrite);
    await logBrew(page, ids[0] ?? '', machine, 18);
    await says(page, 'Blocked · 1 unsaved');
  },
  check: async (page) => {
    await expectReachable(page, indicator(page));
    await indicator(page).click();
    const button = page.getByRole('button', { name: 'Discard change…' });
    await expectReachable(page, button);
    await button.click();
    const question = page.getByRole('alertdialog');
    await expectReachable(page, question.getByRole('button', { name: 'Discard' }));
    await expectReachable(page, question.getByRole('button', { name: 'Keep it' }));
    await press(question, 'Keep it');
    await expect(question).toBeHidden();
  },
});
