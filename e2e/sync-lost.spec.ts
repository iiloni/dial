import { type BrowserContext, expect, type Page, test } from './fixtures';
import {
  APP_LOAD_TIMEOUT,
  type CollectionId,
  disconnect,
  expectAgreement,
  expectPageOf,
  expectStored,
  queuedCount,
  SYNC_TIMEOUT,
  shownRows,
  signUp,
  type TestAccount,
  takenCount,
} from './helpers';

// Changes that reached the server while its answer was lost. The device sends them again, and the
// server says that it has them already (docs/sync.md, "Lost answers").

const NOT_LAYOUT =
  'What the device keeps does not depend on the layout. The first test runs on both.';

const COLLECTIONS = [
  'grinders',
  'burrZeroEvents',
  'brewers',
  'coffees',
  'bags',
  'freezeIntervals',
  'brewLogs',
  'caffeineEntries',
] as const satisfies readonly CollectionId[];

test.beforeEach(() => test.slow());

/** Everything a page has, without what differs until the server's own rows are there. */
async function shown(page: Page) {
  const all = {} as Record<(typeof COLLECTIONS)[number], Record<string, unknown>[]>;
  for (const collection of COLLECTIONS)
    all[collection] = (await shownRows(page, collection))
      .sort((a, b) => (String(a.id) < String(b.id) ? -1 : 1))
      .map(({ createdAt: _, updatedAt: __, asked: ___, ...row }) => {
        // A brew keeps its servings until its entry has streamed.
        if (collection === 'brewLogs') delete row.servings;
        return 'deletedAt' in row ? { ...row, deletedAt: row.deletedAt !== null } : row;
      });
  return all;
}

/** The app's own code that changes gear, beans and brews, to call in the page. */
const libOf = (page: Page) =>
  page.evaluateHandle(async () => ({
    ...(await import(/* @vite-ignore */ '/src/lib/grinders.ts')),
    ...(await import(/* @vite-ignore */ '/src/lib/brewers.ts')),
    ...(await import(/* @vite-ignore */ '/src/lib/coffees.ts')),
    ...(await import(/* @vite-ignore */ '/src/lib/bags.ts')),
    ...(await import(/* @vite-ignore */ '/src/lib/brews.ts')),
    ...(await import(/* @vite-ignore */ '/src/lib/caffeine.ts')),
  }));

/** A bar with gear and an open bag of 250 g, all of it on the device. */
async function openBar(page: Page) {
  const account = await signUp(page);
  const lib = await libOf(page);
  const at = await lib.evaluate((lib): Place => {
    const scale = { scaleMin: 0, scaleMax: 50, scaleStep: 0.5 };
    return {
      grinderId: lib.addGrinder({ name: 'Niche', ...scale, isDefault: true }),
      brewerId: lib.addBrewer({ name: 'Machine', archetype: 'espresso' }),
      bagId: lib.addBag({
        coffeeId: lib.addCoffee({ name: 'Kenya' }),
        initialWeightGrams: 250,
        currency: 'EUR',
        openedDate: '2026-12-01',
      }),
    };
  });
  await expectSettled(page, account);
  return { account, at, lib };
}
/** The device has what the server has, saved, and nothing of its own left. */
async function expectSettled(page: Page, account: TestAccount) {
  await expectAgreement(page, account, COLLECTIONS);
  await waitForSent(page, account);
  await expect.poll(() => takenCount(page, account), { timeout: SYNC_TIMEOUT }).toBe(0);
}
type Place = { bagId: string; brewerId: string; grinderId: string };

const logBrew = async (page: Page, at: Place) =>
  (await libOf(page)).evaluate(
    (lib, at): string => lib.logBrew({ ...at, brewedAt: new Date().toISOString(), doseGrams: 18 }),
    at,
  );

/** Nothing streams from here on. Returns what lets it. */
const holdStreams = (context: BrowserContext) => disconnect(context, '**/api/shapes/**');

/**
 * The server does each change, and its first answer is lost. `before` runs ahead of the try that
 * is answered. Lists the `txid`s of both, by request.
 */
async function loseAnswers(
  context: BrowserContext,
  { only = () => true, before }: { only?: (what: string) => boolean; before?: () => unknown } = {},
) {
  const answers = new Map<string, (number | null)[]>();
  await context.route(/\/api\/(?!auth\/|shapes\/|health|compatibility)/, async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    const what = `${request.method()} ${pathname.replace('/api/', '')} ${request.postData() ?? ''}`;
    if (request.method() === 'GET' || !only(what)) return route.fallback();
    const isAgain = answers.has(what);
    if (isAgain) await before?.();
    const response = await route.fetch();
    const { txid } = (await response.json()) as { txid: number | null };
    answers.set(what, [...(answers.get(what) ?? []), txid]);
    if (isAgain) return route.fulfill({ response });
    await route.abort('connectionreset');
  });
  return answers;
}

/** A row as the server last sent it to the page, also while the page waits to show it. */
const streamedRow = (page: Page, collection: CollectionId, id: string) =>
  page.evaluate(
    async ([collection, id]) => {
      const { syncedCollections } = await import(/* @vite-ignore */ '/src/lib/syncedCollection.ts');
      const { streamedRow } = await import(/* @vite-ignore */ '/src/lib/takenWrites.ts');
      const row = streamedRow(syncedCollections.get(collection).collection, id);
      return row ? { ...row } : null;
    },
    [collection, id] as const,
  );

const waitForSent = (page: Page, account: TestAccount) =>
  expect.poll(() => queuedCount(page, account), { timeout: SYNC_TIMEOUT }).toBe(0);

/** The app closes, and opens again without a connection. */
async function reopenOffline(page: Page, account: TestAccount) {
  const context = page.context();
  const reconnect = await disconnect(context);
  const reopened = await context.newPage();
  await page.close();
  await reopened.goto('/');
  await expectPageOf(reopened, account);
  return { page: reopened, reconnect };
}

/** As another device of the account does it. */
async function elsewhere(
  page: Page,
  account: TestAccount,
  method: string,
  path: string,
  data?: object,
) {
  const { headers } = account;
  const response = await page.request.fetch(`/api/${path}`, { method, headers, data });
  expect(response.ok(), await response.text()).toBe(true);
}

const expectOnlyShown = (page: Page, rows: Awaited<ReturnType<typeof shown>>) =>
  expect.poll(() => shown(page), { timeout: APP_LOAD_TIMEOUT }).toEqual(rows);

test('a brew whose answer was lost is there after a restart offline, with its weight and caffeine', async ({
  page,
  context,
}) => {
  const { account, at } = await openBar(page);
  const stream = await holdStreams(context);
  const answers = await loseAnswers(context);
  const id = await logBrew(page, at);
  await expect.poll(() => [...answers.values()][0]?.length, { timeout: SYNC_TIMEOUT }).toBe(2);
  await waitForSent(page, account);
  expect([...answers.values()]).toEqual([[expect.any(Number), null]]);
  const before = await shown(page);

  const { page: reopened, reconnect } = await reopenOffline(page, account);
  await expectOnlyShown(reopened, before);
  expect(before.brewLogs).toEqual([expect.objectContaining({ id, doseGrams: 18 })]);
  expect(before.bags).toEqual([expect.objectContaining({ remainingWeightGrams: 232 })]);
  expect(before.caffeineEntries).toEqual([expect.objectContaining({ id })]);
  // It is not sent a third time, and the server's own rows take its place.
  await stream();
  await reconnect();
  await expectAgreement(reopened, account, COLLECTIONS);
  await expect.poll(() => takenCount(reopened, account), { timeout: SYNC_TIMEOUT }).toBe(0);
  expect([...answers.values()].flat()).toHaveLength(2);
  expect(await shown(reopened)).toEqual(before);
});

test('everything that was added is there after a restart offline though all answers were lost', async ({
  page,
  context,
  isMobile,
}) => {
  test.skip(isMobile, NOT_LAYOUT);
  const { account, at, lib } = await openBar(page);
  const stream = await holdStreams(context);
  const answers = await loseAnswers(context);
  await lib.evaluate((lib, at) => {
    const now = new Date().toISOString();
    const scale = { scaleMin: 0, scaleMax: 40, scaleStep: 1 };
    // The other grinder is the default no more.
    lib.addGrinder({ name: 'Encore', ...scale, isDefault: true });
    lib.addBurrZeroEvent({ grinderId: at.grinderId, eventType: 'swap_burrs', occurredAt: now });
    lib.addBrewer({ name: 'V60', archetype: 'pour_over', isDefaultForArchetype: true });
    const coffeeId = lib.addCoffee({ name: 'Brazil' });
    lib.addBag({ coffeeId, initialWeightGrams: 500, currency: 'EUR' });
    lib.logBrew({ ...at, brewedAt: now, doseGrams: 18 });
    // All that is left, so that the counter is empty when it is asked again.
    const jar = lib.freezeBag(at.bagId);
    lib.thawPortion(jar, 30);
    lib.addCaffeineEntry({ source: 'custom', label: 'Tea', caffeineMg: 47, consumedAt: now });
  }, at);
  await waitForSent(page, account);
  expect([...answers.values()]).toEqual(Array(9).fill([expect.any(Number), null]));
  const before = await shown(page);
  expect(before.grinders.map(({ isDefault }) => isDefault).sort()).toEqual([false, true]);
  expect(before.bags.map((bag) => bag.remainingWeightGrams).sort()).toEqual([30, 500]);
  expect(before.freezeIntervals.map((portion) => portion.weightGrams).sort()).toEqual([202, 30]);

  const { page: reopened, reconnect } = await reopenOffline(page, account);
  await expectOnlyShown(reopened, before);
  await stream();
  await reconnect();
  await expectAgreement(reopened, account, COLLECTIONS);
  expect(await shown(reopened)).toEqual(before);
});

test('one that an earlier page had sent is kept by the page that sends it again', async ({
  page,
  context,
  isMobile,
}) => {
  test.skip(isMobile, NOT_LAYOUT);
  const { account, at } = await openBar(page);
  await holdStreams(context);
  let isClosed = false;
  let sent = 0;
  await context.route('**/api/brews', async (route) => {
    if (isClosed) return route.fallback();
    await route.fetch();
    sent += 1;
    await route.abort('connectionreset');
  });
  await logBrew(page, at);
  await expect.poll(() => sent).toBeGreaterThan(0);
  const before = await shown(page);
  const second = await context.newPage();
  await page.close();
  isClosed = true;
  await second.goto('/');
  await expectPageOf(second, account);
  await waitForSent(second, account);

  const { page: reopened } = await reopenOffline(second, account);
  await expectOnlyShown(reopened, before);
});

test('an edit queued behind one stays on top of it', async ({ page, context, isMobile }) => {
  test.skip(isMobile, NOT_LAYOUT);
  const { account, at, lib } = await openBar(page);
  const stream = await holdStreams(context);
  await loseAnswers(context);
  const id = await logBrew(page, at);
  await lib.evaluate((lib, id) => void lib.updateBrew(id, { doseGrams: 20, notes: 'Plum' }), id);
  await waitForSent(page, account);

  const { page: reopened, reconnect } = await reopenOffline(page, account);
  await expect
    .poll(() => shownRows(reopened, 'brewLogs'), { timeout: APP_LOAD_TIMEOUT })
    .toEqual([expect.objectContaining({ id, doseGrams: 20, notes: 'Plum' })]);
  expect(await shownRows(reopened, 'bags')).toEqual([
    expect.objectContaining({ remainingWeightGrams: 230 }),
  ]);
  await stream();
  await reconnect();
  await expectAgreement(reopened, account, COLLECTIONS);
});

test('one that another device changed before it was sent again is still there, and makes way', async ({
  page,
  context,
  isMobile,
}) => {
  test.skip(isMobile, NOT_LAYOUT);
  const { account, at } = await openBar(page);
  const stream = await holdStreams(context);
  let id = '';
  let changed = 0;
  await loseAnswers(context, {
    before: async () => {
      await elsewhere(page, account, 'PATCH', `brews/${id}`, { notes: 'Theirs' });
      await elsewhere(page, account, 'PATCH', `bags/${at.bagId}`, { remainingWeightGrams: 50 });
      changed += 1;
    },
  });
  // The page answers for its id before the server is asked again.
  id = await logBrew(page, at);
  await waitForSent(page, account);
  expect(changed).toBe(1);
  const before = await shown(page);

  const { page: reopened, reconnect } = await reopenOffline(page, account);
  await expectOnlyShown(reopened, before);
  expect(before.brewLogs).toHaveLength(1);
  await stream();
  await reconnect();
  await expectAgreement(reopened, account, COLLECTIONS);
  expect(await shownRows(reopened, 'brewLogs')).toEqual([
    expect.objectContaining({ notes: 'Theirs' }),
  ]);
  expect(await shownRows(reopened, 'bags')).toEqual([
    expect.objectContaining({ remainingWeightGrams: 50 }),
  ]);
});

test('one that had streamed never covers what another device did since', async ({
  page,
  context,
  isMobile,
}) => {
  test.skip(isMobile, NOT_LAYOUT);
  const { account, at } = await openBar(page);
  let isAnswered = () => {};
  const asked = new Promise<void>((resolve) => {
    isAnswered = resolve;
  });
  await loseAnswers(context, { before: () => asked });
  const id = await logBrew(page, at);
  // The brew comes back by the stream, and so does all that another device then does.
  const isThere = async () => {
    const response = await page.request.patch(`/api/brews/${id}`, {
      headers: account.headers,
      data: { notes: 'Theirs' },
    });
    return response.ok();
  };
  await expect.poll(isThere, { timeout: SYNC_TIMEOUT }).toBe(true);
  await elsewhere(page, account, 'PATCH', `brews/${id}`, { deleted: true });
  await elsewhere(page, account, 'PATCH', `bags/${at.bagId}`, { remainingWeightGrams: 50 });
  // They stream, though they are not on screen while the brew waits.
  await expect
    .poll(() => streamedRow(page, 'bags', at.bagId), { timeout: SYNC_TIMEOUT })
    .toMatchObject({ remainingWeightGrams: 50 });
  await expect
    .poll(() => streamedRow(page, 'brewLogs', id), { timeout: SYNC_TIMEOUT })
    .toMatchObject({ notes: 'Theirs', deletedAt: expect.any(String) });
  await expect
    .poll(() => streamedRow(page, 'caffeineEntries', id), { timeout: SYNC_TIMEOUT })
    .toMatchObject({ deletedAt: expect.any(String) });
  isAnswered();
  await waitForSent(page, account);
  // Closed any sooner, the device would not have them, and would rightly show the brew.
  await expectStored(page, 'bags', [{ remainingWeightGrams: 50 }]);
  await expectStored(page, 'brewLogs', [{ notes: 'Theirs', deletedAt: expect.any(String) }]);
  await expectStored(page, 'caffeineEntries', [{ deletedAt: expect.any(String) }]);

  const { page: reopened } = await reopenOffline(page, account);
  await expect
    .poll(() => shownRows(reopened, 'bags'), { timeout: APP_LOAD_TIMEOUT })
    .toEqual([expect.objectContaining({ remainingWeightGrams: 50 })]);
  expect(await shownRows(reopened, 'brewLogs')).toEqual([
    expect.objectContaining({ id, notes: 'Theirs', deletedAt: expect.any(String) }),
  ]);
  expect(await shownRows(reopened, 'caffeineEntries')).toEqual([
    expect.objectContaining({ id, deletedAt: expect.any(String) }),
  ]);
});

test('what was deleted stays away after a restart offline though the answer was lost', async ({
  page,
  context,
  isMobile,
}) => {
  test.skip(isMobile, NOT_LAYOUT);
  const { account, at, lib } = await openBar(page);
  const { jar, spare, swapped } = await lib.evaluate((lib, { bagId, grinderId }) => {
    const occurredAt = new Date().toISOString();
    const swap = { eventType: 'swap_burrs', occurredAt };
    const scale = { scaleMin: 0, scaleMax: 40, scaleStep: 1 };
    const coffeeId = lib.addCoffee({ name: 'Brazil' });
    const spare = {
      bagId: lib.addBag({ coffeeId, initialWeightGrams: 500, currency: 'EUR' }),
      brewerId: lib.addBrewer({ name: 'V60', archetype: 'pour_over' }),
      grinderId: lib.addGrinder({ name: 'Encore', ...scale }),
    };
    lib.freezeBag(spare.bagId, { weightGrams: 200 });
    lib.addBurrZeroEvent({ ...swap, grinderId: spare.grinderId });
    // Deleted for good with its bag and brewer, and its caffeine too.
    lib.deleteBrew(lib.logBrew({ ...spare, brewedAt: occurredAt, doseGrams: 18 }));
    return {
      jar: lib.freezeBag(bagId, { weightGrams: 100 }) as string,
      spare: { ...spare, coffeeId } as Place & { coffeeId: string },
      swapped: lib.addBurrZeroEvent({ ...swap, grinderId }) as string,
    };
  }, at);
  await expectSettled(page, account);
  const stream = await holdStreams(context);
  const answers = await loseAnswers(context);
  await lib.evaluate(
    (lib, { jar, spare, swapped }) => {
      lib.deletePortion(jar);
      lib.deleteBurrZeroEvent(swapped);
      lib.deleteBag(spare.bagId);
      lib.deleteCoffee(spare.coffeeId);
      lib.deleteBrewer(spare.brewerId);
      lib.deleteGrinder(spare.grinderId);
    },
    { jar, spare, swapped },
  );
  await waitForSent(page, account);
  expect([...answers.values()]).toEqual(Array(6).fill([expect.any(Number), null]));
  const before = await shown(page);
  expect(before.bags).toEqual([expect.objectContaining({ remainingWeightGrams: 250 })]);

  const { page: reopened, reconnect } = await reopenOffline(page, account);
  await expectOnlyShown(reopened, before);
  const left = Object.fromEntries(COLLECTIONS.map((each) => [each, before[each].length]));
  expect(left).toEqual({
    grinders: 1,
    burrZeroEvents: 0,
    brewers: 1,
    coffees: 1,
    bags: 1,
    freezeIntervals: 0,
    brewLogs: 0,
    caffeineEntries: 0,
  });
  await stream();
  await reconnect();
  await expectAgreement(reopened, account, COLLECTIONS);
});

for (const isLost of [false, true])
  test(`what was added before the first sync is there after a restart offline${isLost ? ' though all answers were lost' : ''}`, async ({
    page,
    context,
    isMobile,
  }) => {
    test.skip(isMobile, NOT_LAYOUT);
    // Nothing has streamed when the server takes them, nor does it afterwards.
    const stream = await holdStreams(context);
    const account = await signUp(page);
    if (isLost) await loseAnswers(context);
    const lib = await libOf(page);
    await lib.evaluate((lib) => {
      const id = lib.addCoffee({ name: 'Kenya' });
      lib.updateCoffee(id, { name: 'Kenya AA' });
      const consumedAt = new Date().toISOString();
      lib.addCaffeineEntry({ source: 'custom', label: 'Tea', caffeineMg: 47, consumedAt });
    });
    // Each waits half a minute for its stream.
    await expect.poll(() => queuedCount(page, account), { timeout: 90_000 }).toBe(0);
    await expect.poll(() => takenCount(page, account)).toBe(3);
    const before = await shown(page);
    expect(before.coffees).toEqual([expect.objectContaining({ name: 'Kenya AA' })]);
    expect(before.caffeineEntries).toEqual([expect.objectContaining({ label: 'Tea' })]);

    const { page: reopened, reconnect } = await reopenOffline(page, account);
    await expectOnlyShown(reopened, before);
    // Also on the page after that. The server's own rows take their place in the end.
    await reopened.reload();
    await expectOnlyShown(reopened, before);
    await stream();
    await reconnect();
    await expectSettled(reopened, account);
    expect(await shown(reopened)).toEqual(before);
  });
