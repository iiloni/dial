import { type BrowserContext, expect, type Page, test } from './fixtures';
import {
  APP_LOAD_TIMEOUT,
  type CollectionId,
  disconnect,
  expectAgreement,
  expectPageOf,
  SYNC_TIMEOUT,
  serverRows,
  shownRows,
  signUp,
  type TestAccount,
  watchWrites,
} from './helpers';

// Brews and caffeine through the code their controls will use (`lib/brews` and `lib/caffeine`):
// what a device shows of the brew, the bag, the portion and the caffeine is what the server has.

const COLLECTIONS = [
  'grinders',
  'brewers',
  'coffees',
  'bags',
  'freezeIntervals',
  'brewLogs',
  'caffeineEntries',
] as const satisfies readonly CollectionId[];

/** Everything a page has, without what differs until the server has answered. */
async function shown(page: Page) {
  const all: Record<string, Record<string, unknown>[]> = {};
  for (const collection of COLLECTIONS) {
    const rows = await shownRows(page, collection);
    all[collection] = rows
      .sort((a, b) => (String(a.id) < String(b.id) ? -1 : 1))
      .map(({ createdAt: _, updatedAt: __, asked: ___, ...row }) => {
        // A brew keeps its servings until its entry has streamed.
        if (collection === 'brewLogs') delete row.servings;
        // The server's own time. Whether it is set is what a device predicts.
        return 'deletedAt' in row ? { ...row, deletedAt: row.deletedAt !== null } : row;
      });
  }
  return all;
}

type Place = { bagId: string; brewerId: string; grinderId: string };

/** An open bag, and what it is brewed with. */
const addPlace = (page: Page, weight = 250) =>
  page.evaluate(async (weight): Promise<Place> => {
    const { addCoffee } = await import(/* @vite-ignore */ '/src/lib/coffees.ts');
    const { addBag } = await import(/* @vite-ignore */ '/src/lib/bags.ts');
    const { addBrewer } = await import(/* @vite-ignore */ '/src/lib/brewers.ts');
    const { addGrinder } = await import(/* @vite-ignore */ '/src/lib/grinders.ts');
    const coffeeId = addCoffee({ name: 'Kenya', roaster: 'Lantern' });
    return {
      bagId: addBag({
        coffeeId,
        initialWeightGrams: 250,
        remainingWeightGrams: weight,
        currency: 'EUR',
        roastDate: '2026-11-20',
        openedDate: '2026-12-01',
        priceCents: 1650,
      }),
      brewerId: addBrewer({ name: 'Machine', archetype: 'espresso' }),
      grinderId: addGrinder({ name: 'Niche', scaleMin: 0, scaleMax: 50, scaleStep: 0.5 }),
    };
  }, weight);

const logBrew = (page: Page, values: Place & { doseGrams: number; [field: string]: unknown }) =>
  page.evaluate(async (values) => {
    const { logBrew } = await import(/* @vite-ignore */ '/src/lib/brews.ts');
    return logBrew({ brewedAt: new Date().toISOString(), ...values }) as string;
  }, values);
const updateBrew = (page: Page, id: string, values: object) =>
  page.evaluate(
    async ([id, values]) => {
      const { updateBrew } = await import(/* @vite-ignore */ '/src/lib/brews.ts');
      updateBrew(id, values);
    },
    [id, values] as const,
  );

/** What the server has in bags, in the freezer, taken by brews and drunk. */
async function totals(page: Page, account: TestAccount) {
  const rows = (collection: CollectionId) => serverRows(page.request, account, collection);
  const sum = (all: Record<string, unknown>[], field: string) =>
    Number(all.reduce((total, row) => total + Number(row[field]), 0).toFixed(6));
  const portions = await rows('freezeIntervals');
  const entries = await rows('caffeineEntries');
  return {
    counter: sum(await rows('bags'), 'remainingWeightGrams'),
    frozen: sum(
      portions.filter(({ thawedAt }) => thawedAt === null),
      'weightGrams',
    ),
    taken: sum(await rows('brewLogs'), 'deductedGrams'),
    mg: sum(
      entries.filter(({ deletedAt }) => deletedAt === null),
      'caffeineMg',
    ),
  };
}

/** What a page shows offline stays through a restart, and is what the server has afterwards. */
async function expectLasting(
  page: Page,
  context: BrowserContext,
  account: TestAccount,
  reconnect: () => Promise<void>,
) {
  const before = await shown(page);
  const reopened = await context.newPage();
  await page.close();
  await reopened.goto('/');
  await expectPageOf(reopened, account);
  await expect.poll(() => shown(reopened), { timeout: APP_LOAD_TIMEOUT }).toEqual(before);
  await reconnect();
  await expectAgreement(reopened, account, COLLECTIONS);
  expect(await shown(reopened)).toEqual(before);
  return before;
}

test('brews logged and edited offline look the same after a restart, and once the server has them', async ({
  page,
  context,
}) => {
  const account = await signUp(page, 'Asia/Kathmandu');
  await expectAgreement(page, account, ['bars', ...COLLECTIONS]);
  const reconnect = await disconnect(context);
  const at = await addPlace(page);
  const other = await addPlace(page, 30);
  await page.evaluate(
    async ([at, other]) => {
      const { freezeBag } = await import(/* @vite-ignore */ '/src/lib/bags.ts');
      const { addBrewer } = await import(/* @vite-ignore */ '/src/lib/brewers.ts');
      const { logBrew, updateBrew } = await import(/* @vite-ignore */ '/src/lib/brews.ts');

      const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
      const log = (values: object) =>
        logBrew({ ...at, brewedAt: hoursAgo(2), doseGrams: 18, ...values });
      const jar = freezeBag(at.bagId, { weightGrams: 60.3 });
      const ground = { groundFrozen: true, freezeIntervalId: jar };
      const v60 = addBrewer({
        name: 'V60',
        archetype: 'pour_over',
        extractionFactorOverride: 0.83,
      });

      // A brew of every kind, late and out of order.
      const first = log({ brewedAt: hoursAgo(1), servings: 0.5, tasteBucket: 'sour', rating: 3 });
      const second = log({ brewedAt: hoursAgo(50), doseGrams: 17.35, previousBrewId: first });
      const frozen = log({ brewedAt: hoursAgo(5.5), ...ground });
      const custom = { drinkStyle: 'custom', drinkStyleCustom: 'Bon bon' };
      log({
        brewerId: v60,
        grinderId: null,
        extractionParams: [{ name: 'Zest', value: 'x' }],
        ...custom,
      });
      // The last 30 g of a bag, over two brews.
      log({ ...other, doseGrams: 20 });
      const short = log({ ...other, doseGrams: 20 });
      // Every edit of the data model's table.
      updateBrew(first, { doseGrams: 19.95, notes: 'Plum' });
      updateBrew(first, { brewerId: v60 });
      updateBrew(second, ground);
      updateBrew(frozen, { groundFrozen: false, freezeIntervalId: null });
      updateBrew(second, { brewedAt: hoursAgo(30) });
      updateBrew(short, { bagId: at.bagId, doseGrams: 21.1 });
      updateBrew(frozen, { bagId: other.bagId });
      updateBrew(short, { grinderId: at.grinderId });
    },
    [at, other] as const,
  );
  const before = await expectLasting(page, context, account, reconnect);
  expect(before.brewLogs).toHaveLength(6);
  expect(before.caffeineEntries).toHaveLength(6);
});

test('what is deleted, undone and drunk offline looks the same once the server has it', async ({
  page,
  context,
}) => {
  const account = await signUp(page, 'Asia/Kathmandu');
  await expectAgreement(page, account, ['bars', ...COLLECTIONS]);
  const reconnect = await disconnect(context);
  const at = await addPlace(page);
  const spare = await addPlace(page);
  await page.evaluate(
    async ([at, spare]) => {
      const cellar = await import(/* @vite-ignore */ '/src/lib/bags.ts');
      const caffeine = await import(/* @vite-ignore */ '/src/lib/caffeine.ts');
      const { deleteGrinder } = await import(/* @vite-ignore */ '/src/lib/grinders.ts');
      const brews = await import(/* @vite-ignore */ '/src/lib/brews.ts');

      const log = (values: object) =>
        brews.logBrew({ ...at, brewedAt: new Date().toISOString(), doseGrams: 18, ...values });
      const jar = cellar.freezeBag(at.bagId, { weightGrams: 60.3 });
      const frozen = log({ groundFrozen: true, freezeIntervalId: jar });
      brews.deleteBrew(frozen);
      brews.updateBrew(frozen, { doseGrams: 16 });
      // Its portion is on the counter by the time it is restored.
      cellar.thawPortion(jar);
      brews.restoreBrew(frozen);
      caffeine.updateCaffeineEntry(frozen, { servings: 0 });
      cellar.deletePortion(jar);
      // Undone and gone for good with its bag, though another brew names it.
      const lost = log(spare);
      log({ previousBrewId: lost, doseGrams: 7 });
      brews.deleteBrew(lost);
      cellar.deleteBag(spare.bagId);
      deleteGrinder(spare.grinderId);
      cellar.updateBag(at.bagId, { remainingWeightGrams: 3 });
      log({});

      const consumedAt = new Date().toISOString();
      const drink = { source: 'custom', label: 'Tea', caffeineMg: 47, consumedAt };
      const tea = caffeine.addCaffeineEntry(drink);
      caffeine.updateCaffeineEntry(tea, { servings: 2.25, caffeineMg: 40 });
      caffeine.deleteCaffeineEntry(caffeine.addCaffeineEntry(drink));
    },
    [at, spare] as const,
  );
  const before = await expectLasting(page, context, account, reconnect);
  expect(before.brewLogs).toHaveLength(3);
  expect(before.caffeineEntries).toHaveLength(5);
  expect(before.bags).toHaveLength(1);
  expect(before.grinders).toHaveLength(1);
});

test('brews whose answers are lost move their weight and caffeine once', async ({
  page,
  context,
}) => {
  const account = await signUp(page);
  const at = await addPlace(page);
  await expectAgreement(page, account, COLLECTIONS);
  const lost = new Set<string>();
  await context.route('**/api/brews**', async (route) => {
    const what = `${route.request().method()} ${route.request().postData()}`;
    if (lost.has(what)) return route.fallback();
    lost.add(what);
    // The server does it, and nobody hears of it.
    await route.fetch();
    await route.abort('connectionreset');
  });
  const writes = watchWrites(context);
  const id = await logBrew(page, { ...at, doseGrams: 18 });
  await updateBrew(page, id, { doseGrams: 20 });
  await updateBrew(page, id, { deleted: true });
  await updateBrew(page, id, { deleted: false });
  await expect.poll(() => writes.length, { timeout: SYNC_TIMEOUT }).toBe(8);
  await expectAgreement(page, account, COLLECTIONS);
  expect(await totals(page, account)).toEqual({ counter: 230, frozen: 0, taken: 20, mg: 209 });
});

test('two devices that were offline brew from one bag, and agree', async ({
  page,
  context,
  browser,
}) => {
  const account = await signUp(page);
  const at = await addPlace(page, 50);
  const shared = await logBrew(page, { ...at, doseGrams: 10 });
  await expectAgreement(page, account, COLLECTIONS);

  const other = await browser.newContext({ storageState: await context.storageState() });
  try {
    const second = await other.newPage();
    await second.goto('/');
    await expectPageOf(second, account);
    await expectAgreement(second, account, COLLECTIONS);
    const [reconnect, reconnectOther] = [await disconnect(context), await disconnect(other)];
    // Each has 40 g, and takes 36 of them.
    await logBrew(page, { ...at, doseGrams: 18 });
    await logBrew(page, { ...at, doseGrams: 18 });
    await updateBrew(page, shared, { deleted: true });
    await logBrew(second, { ...at, doseGrams: 18 });
    await logBrew(second, { ...at, doseGrams: 18 });
    await updateBrew(second, shared, { doseGrams: 12, rating: 5 });

    await reconnect();
    await expectAgreement(page, account, COLLECTIONS);
    await reconnectOther();
    for (const each of [second, page]) await expectAgreement(each, account, COLLECTIONS);
    // 50 g were there. The third brew found 14, and the fourth none.
    expect(await totals(page, account)).toEqual({ counter: 0, frozen: 0, taken: 50, mg: 4 * 188 });
  } finally {
    await other.close();
  }
});

test('what the server refuses is undone, with everything it changed', async ({ page, context }) => {
  const account = await signUp(page);
  const [at, gone] = [await addPlace(page), await addPlace(page)];
  const kept = await logBrew(page, { ...at, doseGrams: 18 });
  await expectAgreement(page, account, COLLECTIONS);
  const reconnect = await disconnect(context);
  const api = async (method: string, path: string, data?: object) => {
    const { headers } = account;
    const response = await page.request.fetch(`/api/${path}`, { method, headers, data });
    expect(response.ok()).toBeTruthy();
  };

  // A brew from a bag that is gone, and an edit of another that would have moved there.
  await logBrew(page, { ...at, bagId: gone.bagId, doseGrams: 18 });
  await updateBrew(page, kept, { bagId: gone.bagId, doseGrams: 30 });
  await api('DELETE', `bags/${gone.bagId}`);
  // A brewer that got its first brew meanwhile.
  await page.evaluate(async (id) => {
    const { deleteBrewer } = await import(/* @vite-ignore */ '/src/lib/brewers.ts');
    deleteBrewer(id);
  }, gone.brewerId);
  const late = { bagId: at.bagId, brewerId: gone.brewerId, doseGrams: 15 };
  await api('POST', 'brews', {
    ...late,
    id: crypto.randomUUID(),
    brewedAt: '2026-12-02T08:00:00Z',
  });

  await reconnect();
  await expect(page.getByText('It was deleted on another device.').first()).toBeVisible({
    timeout: SYNC_TIMEOUT,
  });
  await expectAgreement(page, account, COLLECTIONS);
  expect(await totals(page, account)).toEqual({ counter: 217, frozen: 0, taken: 33, mg: 345 });
  expect(await shownRows(page, 'brewers')).toHaveLength(2);
});
