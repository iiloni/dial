import { expect, type Page, test } from './fixtures';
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

// Gear and the cellar through the code their controls will use (`lib/grinders`, `lib/brewers`,
// `lib/coffees` and `lib/bags`): what a device shows offline is what the server then has.

const COLLECTIONS = [
  'grinders',
  'burrZeroEvents',
  'brewers',
  'coffees',
  'bags',
  'freezeIntervals',
] as const satisfies readonly CollectionId[];

/** Everything a page has, without what differs until the server has answered. */
async function shown(page: Page) {
  const all: Record<string, unknown[]> = {};
  for (const collection of COLLECTIONS) {
    const rows = await shownRows(page, collection);
    all[collection] = rows
      .sort((a, b) => (String(a.id) < String(b.id) ? -1 : 1))
      .map(({ createdAt: _, updatedAt: __, asked: ___, ...row }) => ({
        ...row,
        // The server's own times. Whether they are set is what a device predicts.
        ...('archivedAt' in row && { archivedAt: row.archivedAt !== null }),
        ...('finishedAt' in row && { finishedAt: row.finishedAt !== null }),
      }));
  }
  return all;
}

/** Adds a coffee and a bag of 250 g, and returns the bag's id. */
const addBag = (page: Page) =>
  page.evaluate(async () => {
    const { addCoffee } = await import(/* @vite-ignore */ '/src/lib/coffees.ts');
    const { addBag } = await import(/* @vite-ignore */ '/src/lib/bags.ts');
    const coffeeId = addCoffee({ name: 'Kenya', origins: ['Kenya'] });
    return addBag({
      coffeeId,
      initialWeightGrams: 250,
      currency: 'EUR',
      openedDate: '2026-12-01',
    }) as string;
  });
const freezeBag = (page: Page, id: string, weightGrams?: number) =>
  page.evaluate(
    async ([id, weightGrams]) => {
      const { freezeBag } = await import(/* @vite-ignore */ '/src/lib/bags.ts');
      return freezeBag(id, { weightGrams }) as string;
    },
    [id, weightGrams] as const,
  );
const thawPortion = (page: Page, id: string, weightGrams?: number) =>
  page.evaluate(
    async ([id, weightGrams]) => {
      const { thawPortion } = await import(/* @vite-ignore */ '/src/lib/bags.ts');
      return thawPortion(id, weightGrams) as string;
    },
    [id, weightGrams] as const,
  );

/** What the server has on the counter and in the freezer. */
async function weights(page: Page, account: TestAccount) {
  const [bag] = await serverRows(page.request, account, 'bags');
  const portions = await serverRows(page.request, account, 'freezeIntervals');
  const open = portions.filter(({ thawedAt }) => thawedAt === null);
  return {
    counter: bag?.remainingWeightGrams,
    frozen: open.reduce((sum, { weightGrams }) => sum + Number(weightGrams), 0),
    status: bag?.status,
  };
}

test('work done offline looks the same after a restart, and once the server has it', async ({
  page,
  context,
}) => {
  const account = await signUp(page);
  await expectAgreement(page, account, COLLECTIONS);
  const reconnect = await disconnect(context);
  await page.evaluate(async () => {
    const gear = await import(/* @vite-ignore */ '/src/lib/grinders.ts');
    const { addBrewer, updateBrewer } = await import(/* @vite-ignore */ '/src/lib/brewers.ts');
    const { addCoffee, updateCoffee } = await import(/* @vite-ignore */ '/src/lib/coffees.ts');
    const cellar = await import(/* @vite-ignore */ '/src/lib/bags.ts');

    const scale = { scaleMin: 0, scaleMax: 40, scaleStep: 0.5 };
    const first = gear.addGrinder({ name: ' Niche ', ...scale, isDefault: true });
    const second = gear.addGrinder({ name: 'Encore', ...scale, isDefault: true });
    const third = gear.addGrinder({ name: 'Old', ...scale });
    const log = { eventType: 'adjust_zero', occurredAt: new Date().toISOString() };
    gear.addBurrZeroEvent({ ...log, grinderId: first, zeroOffsetDelta: 1.5 });
    gear.addBurrZeroEvent({ ...log, grinderId: third });
    gear.updateGrinder(first, { isDefault: true });
    gear.updateGrinder(second, { archived: true });
    gear.deleteGrinder(third);
    const v60 = addBrewer({ name: 'V60', archetype: 'pour_over', isDefaultForArchetype: true });
    addBrewer({ name: 'Chemex', archetype: 'pour_over', isDefaultForArchetype: true });
    updateBrewer(v60, { isDefaultForArchetype: true, defaultTargetRatio: 16.666 });

    const coffeeId = addCoffee({ name: 'Kenya', tastingNotes: ['Plum', 'plum ', ''] });
    updateCoffee(coffeeId, { caffeineClass: 'custom', customCaffeineFraction: 0.0123 });
    const bag = { coffeeId, initialWeightGrams: 250, currency: 'EUR' };
    // One of each state, by way of everything that moves weight.
    const active = cellar.addBag(bag);
    cellar.updateBag(active, { openedDate: '2026-12-01' });
    const jar = cellar.freezeBag(active, { weightGrams: 100.3, note: 'Jar' });
    const part = cellar.thawPortion(jar, 30.1);
    cellar.updateBag(active, { remainingWeightGrams: 20 });
    cellar.refreezePortion(part);
    cellar.thawPortion(jar);
    cellar.deletePortion(cellar.freezeBag(active, { weightGrams: 5 }));
    cellar.updatePortion(jar, { note: 'Top shelf' });
    const frozen = cellar.addBag(bag);
    cellar.freezeBag(frozen);
    const finished = cellar.addBag({ ...bag, remainingWeightGrams: 3 });
    cellar.freezeBag(finished, { weightGrams: 1 });
    cellar.updateBag(finished, { finished: true });
    cellar.addBag(bag);
    const gone = cellar.addBag(bag);
    cellar.freezeBag(gone, { weightGrams: 100 });
    cellar.deleteBag(gone);
  });
  const before = await shown(page);
  expect(before.bags).toHaveLength(4);
  expect(before.freezeIntervals).toHaveLength(4);
  expect(before.grinders).toHaveLength(2);
  expect(before.burrZeroEvents).toHaveLength(1);

  const reopened = await context.newPage();
  await page.close();
  await reopened.goto('/');
  await expectPageOf(reopened, account);
  await expect.poll(() => shown(reopened), { timeout: APP_LOAD_TIMEOUT }).toEqual(before);

  await reconnect();
  await expectAgreement(reopened, account, COLLECTIONS);
  expect(await shown(reopened)).toEqual(before);
});

test('a freeze and a thaw whose answers are lost move their weight once', async ({
  page,
  context,
}) => {
  const account = await signUp(page);
  const bag = await addBag(page);
  await expectAgreement(page, account, COLLECTIONS);
  const lost = new Set<string>();
  await context.route('**/api/freeze-intervals**', async (route) => {
    const what = `${route.request().method()} ${route.request().postData()}`;
    if (lost.has(what)) return route.fallback();
    lost.add(what);
    // The server does it, and nobody hears of it.
    await route.fetch();
    await route.abort('connectionreset');
  });
  const writes = watchWrites(context);
  const portion = await freezeBag(page, bag, 100);
  await thawPortion(page, portion, 30);
  await thawPortion(page, portion);
  await expect.poll(() => writes.length, { timeout: SYNC_TIMEOUT }).toBe(6);
  await expectAgreement(page, account, COLLECTIONS);
  expect(await weights(page, account)).toEqual({ counter: 250, frozen: 0, status: 'active' });
});

test('two devices that were offline keep every bean', async ({ page, context, browser }) => {
  const account = await signUp(page);
  const bag = await addBag(page);
  const portion = await freezeBag(page, bag, 100);
  await expectAgreement(page, account, COLLECTIONS);

  const other = await browser.newContext({ storageState: await context.storageState() });
  try {
    const second = await other.newPage();
    await second.goto('/');
    await expectPageOf(second, account);
    await expectAgreement(second, account, COLLECTIONS);
    const [reconnect, reconnectOther] = [await disconnect(context), await disconnect(other)];
    // Both thaw the same beans, and one freezes all it then has.
    await thawPortion(page, portion);
    await freezeBag(page, bag);
    await thawPortion(second, portion, 40);
    await freezeBag(second, bag, 50);

    await reconnect();
    await expectAgreement(page, account, COLLECTIONS);
    expect(await weights(page, account)).toEqual({ counter: 0, frozen: 250, status: 'frozen' });
    await reconnectOther();
    // Its thaw finds the portion thawed, and its freeze an empty counter.
    for (const each of [second, page]) await expectAgreement(each, account, COLLECTIONS);
    expect(await weights(page, account)).toEqual({ counter: 0, frozen: 250, status: 'frozen' });
  } finally {
    await other.close();
  }
});

test('a thaw of a portion that is gone is undone, with what it made of the bag', async ({
  page,
  context,
}) => {
  const account = await signUp(page);
  const bag = await addBag(page);
  const portion = await freezeBag(page, bag, 100);
  await expectAgreement(page, account, COLLECTIONS);
  const reconnect = await disconnect(context);
  await thawPortion(page, portion);
  const { headers } = account;
  const removed = await page.request.delete(`/api/freeze-intervals/${portion}`, { headers });
  expect(removed.ok()).toBeTruthy();
  await reconnect();
  await expect(page.getByText('It was deleted on another device.')).toBeVisible({
    timeout: SYNC_TIMEOUT,
  });
  await expectAgreement(page, account, COLLECTIONS);
  expect(await weights(page, account)).toEqual({ counter: 250, frozen: 0, status: 'active' });
});
