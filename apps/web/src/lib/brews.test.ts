import type { UpdateBrew } from '@dial/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mocks } from '../test/operations';

/**
 * Brews and caffeine over collections in memory (`test/operations.ts`). `brewWrites.test.ts` in
 * `@dial/shared` tests what each write comes to, and `e2e/brews-sync.spec.ts` that the server then
 * has what a device showed.
 */
const mocks = vi.hoisted((): Mocks => ({ sent: [], rules: new Map() }));
const signedIn = vi.hoisted(() => ({ user: { id: 'ada' } as { id: string } | null }));

vi.mock('./auth', () => ({ getSignedInUser: () => signedIn.user }));
vi.mock('./api', async () => (await import('../test/operations')).mockApi(mocks));
vi.mock('./syncedCollection', async () => {
  const { mockSyncedCollection } = await import('../test/operations');
  return mockSyncedCollection(mocks, await import('@tanstack/react-db'));
});
vi.mock('./collections', async () => {
  const { mockCollections } = await import('../test/operations');
  const { createTransaction } = await import('@tanstack/react-db');
  return mockCollections(mocks, { createTransaction, ...(await import('./writeRequests')) });
});

const load = async () => ({
  ...(await import('./bags')),
  ...(await import('./brewers')),
  ...(await import('./coffees')),
  ...(await import('./grinders')),
  ...(await import('./brews')),
  ...(await import('./caffeine')),
  bags: (await import('./synced/bags')).bags,
  portions: (await import('./synced/freezeIntervals')).freezeIntervals,
  grinders: (await import('./synced/grinders')).grinders,
  brewers: (await import('./synced/brewers')).brewers,
  brews: (await import('./synced/brewLogs')).brewLogs,
  entries: (await import('./synced/caffeineEntries')).caffeineEntries,
});
let lib: Awaited<ReturnType<typeof load>>;

beforeEach(async () => {
  mocks.sent.length = 0;
  signedIn.user = { id: 'ada' };
  vi.resetModules();
  lib = await load();
});

const sent = () => mocks.sent.splice(0);
const anyTime = expect.stringMatching(/^\d{4}-.*Z$/);
const BREWED = '2026-12-10T07:30:00.000Z';

/** An open bag of 250 g, with what it is brewed with. */
function place(values: object = {}) {
  const coffeeId = lib.addCoffee({ name: 'Kenya', roaster: 'Lantern' });
  const bag = { coffeeId, initialWeightGrams: 250, currency: 'EUR', openedDate: '2026-12-01' };
  const at = {
    bagId: lib.addBag({ ...bag, ...values }),
    brewerId: lib.addBrewer({ name: 'Machine', archetype: 'espresso' }),
    grinderId: lib.addGrinder({ name: 'Niche', scaleMin: 0, scaleMax: 40, scaleStep: 1 }),
  };
  sent();
  return at;
}
const log = (at: ReturnType<typeof place>, values: object = {}) =>
  lib.logBrew({ ...at, brewedAt: BREWED, doseGrams: 18, ...values });
/** The counter, and the open portions. */
const beans = (bagId: string) => [
  lib.bags.get(bagId)!.remainingWeightGrams,
  ...[...lib.portions.values()]
    .filter((portion) => portion.bagId === bagId && !portion.thawedAt)
    .map(({ weightGrams }) => weightGrams),
];

describe('brews', () => {
  it('sends what the user entered, and shows all that comes of it', () => {
    const at = place({ openedDate: null });
    const id = log(at, { servings: 0.5, notes: ' Plum ' });
    const [[name, body] = []] = sent();
    expect(name).toBe('createBrew');
    expect(body).toMatchObject({ ...at, id, brewedAt: BREWED, servings: 0.5, notes: 'Plum' });
    // None of what the server works out itself.
    expect(
      Object.keys(body as object).filter((field) => /snap|deduc|coffee|arch/.test(field)),
    ).toEqual([]);
    expect(lib.bags.get(at.bagId)).toMatchObject({
      remainingWeightGrams: 232,
      openedDate: '2026-12-10',
      status: 'active',
    });
    expect(lib.brews.get(id)).toMatchObject({
      loggedBy: 'ada',
      drinkStyle: 'straight_espresso',
      deductedGrams: 18,
      snapshotCoffeeName: 'Kenya',
      snapshotEstimatedCaffeineMg: 188,
    });
    expect(lib.entries.get(id)).toMatchObject({
      id,
      userId: 'ada',
      source: 'brew',
      brewLogId: id,
      consumedAt: BREWED,
      label: 'Kenya',
      caffeineMg: 188,
      servings: 0.5,
    });
  });

  it('sends one request for each edit, delete and undo', () => {
    const at = place();
    const portion = lib.freezeBag(at.bagId, { weightGrams: 100 })!;
    const id = log(at, { groundFrozen: true, freezeIntervalId: portion });
    expect(beans(at.bagId)).toEqual([150, 82]);
    sent();
    lib.updateBrew(id, { doseGrams: 20 });
    expect(beans(at.bagId)).toEqual([150, 80]);
    lib.updateBrew(id, { groundFrozen: false, freezeIntervalId: null });
    expect(beans(at.bagId)).toEqual([130, 100]);
    lib.deleteBrew(id);
    expect(beans(at.bagId)).toEqual([150, 100]);
    expect(lib.entries.get(id)!.deletedAt).toEqual(anyTime);
    lib.restoreBrew(id);
    expect(beans(at.bagId)).toEqual([130, 100]);
    expect(lib.entries.get(id)).toMatchObject({ deletedAt: null, caffeineMg: 209 });
    expect(sent()).toEqual([
      ['updateBrew', id, { doseGrams: 20 }],
      ['updateBrew', id, { groundFrozen: false, freezeIntervalId: null }],
      ['updateBrew', id, { deleted: true }],
      ['updateBrew', id, { deleted: false }],
    ]);
  });

  it('sends only the fields that differ, and nothing when none does', () => {
    const at = place();
    const other = place();
    const params = [
      { name: 'Pours', value: '3' },
      { name: 'Bloom', value: '45 s' },
    ];
    const id = log(at, { extractionParams: params });
    sent();
    const same: UpdateBrew = {
      ...at,
      doseGrams: 18.04,
      brewedAt: BREWED,
      extractionParams: params.map(({ name, value }) => ({ name: ` ${name}`, value: `${value} ` })),
      deleted: false,
      groundFrozen: false,
      freezeIntervalId: null,
    };
    expect(lib.updateBrew(id, same)).toBeNull();
    expect(sent()).toEqual([]);
    // The coffee was renamed since, which the brew does not take over.
    lib.updateCoffee(lib.bags.get(at.bagId)!.coffeeId, { name: 'Peru' });
    sent();
    lib.updateBrew(id, { ...same, rating: 4 });
    expect(sent()).toEqual([['updateBrew', id, { rating: 4 }]]);
    expect(lib.brews.get(id)!.snapshotCoffeeName).toBe('Kenya');
    lib.updateBrew(id, { ...same, bagId: other.bagId });
    expect(sent()).toEqual([['updateBrew', id, { bagId: other.bagId }]]);
    expect([beans(at.bagId), beans(other.bagId)]).toEqual([[250], [232]]);
    const extractionParams = params.toReversed();
    lib.updateBrew(id, { extractionParams });
    expect(sent()).toEqual([['updateBrew', id, { extractionParams }]]);
  });

  it('sends a taste with its recommendation, which another taste clears', () => {
    const recommendation = {
      version: 1 as const,
      action: 'puck_prep' as const,
      field: null,
      from: null,
      value: null,
      steps: null,
      nextStep: 2 as const,
      dialedIn: false,
    };
    const advised = { guidedRecommendation: recommendation, guidedAccepted: true };
    const id = log(place(), { tasteBucket: 'sour', guidedStep: 2, ...advised });
    sent();
    // The same advice for another taste.
    lib.updateBrew(id, { tasteBucket: 'both_sour_bitter', ...advised });
    expect(sent()).toEqual([['updateBrew', id, { tasteBucket: 'both_sour_bitter', ...advised }]]);
    expect(lib.brews.get(id)).toMatchObject(advised);
    lib.updateBrew(id, { tasteBucket: 'balanced' });
    const none = { guidedRecommendation: null, guidedAccepted: null };
    expect(sent()).toEqual([['updateBrew', id, { tasteBucket: 'balanced', ...none }]]);
    expect(lib.brews.get(id)).toMatchObject(none);
  });

  it('refuses at once what the server would', () => {
    const [at, other] = [place(), place()];
    const foreign = lib.freezeBag(other.bagId, { weightGrams: 50 });
    const id = log(at);
    sent();
    const ground = { groundFrozen: true, freezeIntervalId: foreign };
    expect(() => log(at, ground)).toThrow('another bag');
    expect(() => lib.updateBrew(id, ground)).toThrow('another bag');
    expect(() => log({ ...at, brewerId: other.bagId })).toThrow('not on this device');
    signedIn.user = null;
    expect(() => log(at)).toThrow('Nobody is signed in');
    expect(sent()).toEqual([]);
    expect(beans(at.bagId)).toEqual([232]);
  });

  it('edits a brew of another member, whose caffeine it never has', async () => {
    const at = place();
    const id = log(at);
    const { write } = await import('./collections');
    write(() => lib.entries.delete(id));
    lib.updateBrew(id, { doseGrams: 20 });
    expect(beans(at.bagId)).toEqual([230]);
    expect(lib.entries.has(id)).toBe(false);
  });

  it('clears what is deleted from the brews that name it', () => {
    const at = place();
    const kept = place();
    const portion = lib.freezeBag(at.bagId, { weightGrams: 100 })!;
    const first = log(at, { groundFrozen: true, freezeIntervalId: portion });
    const next = log(kept, { previousBrewId: first });
    for (const remove of [
      () => lib.deleteBag(at.bagId),
      () => lib.deleteBrewer(at.brewerId),
      () => lib.deleteGrinder(at.grinderId),
    ])
      expect(remove).toThrow('still has brews');
    lib.deletePortion(portion);
    expect(lib.brews.get(first)).toMatchObject({ groundFrozen: true, freezeIntervalId: null });
    lib.deleteBrew(first);
    expect(beans(at.bagId)).toEqual([250]);
    lib.deleteGrinder(at.grinderId);
    expect(lib.brews.get(first)).toMatchObject({ grinderId: null, snapshotGrinderName: 'Niche' });
    sent();
    lib.deleteBag(at.bagId);
    expect(sent()).toEqual([['deleteBag', at.bagId]]);
    expect([...lib.brews.keys()]).toEqual([next]);
    expect([...lib.entries.keys()]).toEqual([next]);
    expect(lib.brews.get(next)!.previousBrewId).toBeNull();
    lib.deleteBrew(next);
    lib.deleteBrewer(kept.brewerId);
    expect([lib.brews.size, lib.entries.size]).toEqual([0, 0]);
  });
});

describe('caffeine from outside', () => {
  const tea = { source: 'preset', label: 'Tea', caffeineMg: 47, consumedAt: BREWED } as const;

  it('adds, changes, deletes and restores a drink', () => {
    const id = lib.addCaffeineEntry(tea);
    lib.updateCaffeineEntry(id, { servings: 2 });
    lib.deleteCaffeineEntry(id);
    expect(lib.entries.get(id)).toMatchObject({ userId: 'ada', servings: 2, deletedAt: anyTime });
    lib.restoreCaffeineEntry(id);
    expect(lib.entries.get(id)).toMatchObject({ brewLogId: null, deletedAt: null });
    expect(sent()).toEqual([
      ['createCaffeineEntry', { ...tea, id, servings: 1 }],
      ['updateCaffeineEntry', id, { servings: 2 }],
      ['updateCaffeineEntry', id, { deleted: true }],
      ['updateCaffeineEntry', id, { deleted: false }],
    ]);
  });

  it('changes only how much of a brew was drunk', () => {
    const id = log(place());
    sent();
    lib.updateCaffeineEntry(id, { servings: 0 });
    expect(() => lib.updateCaffeineEntry(id, { caffeineMg: 1 })).toThrow('only the servings');
    expect(() => lib.deleteCaffeineEntry(id)).toThrow('only the servings');
    expect(sent()).toEqual([['updateCaffeineEntry', id, { servings: 0 }]]);
  });

  it('shows no time after now', () => {
    const id = lib.addCaffeineEntry({ ...tea, consumedAt: '2999-01-01T00:00:00.000Z' });
    expect(Date.parse(lib.entries.get(id)!.consumedAt)).toBeLessThanOrEqual(Date.now());
  });
});
