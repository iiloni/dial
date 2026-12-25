import { beforeEach, expect, it, vi } from 'vitest';
import type { Mocks } from '../test/operations';
import type { BrewDraft } from './brewForm';

/** A draft that outlived its Save, over collections in memory (`test/operations.ts`). */
const mocks = vi.hoisted((): Mocks => ({ sent: [], rules: new Map() }));

vi.mock('./auth', () => ({ getSignedInUser: () => ({ id: 'ada' }) }));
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
  ...(await import('./brews')),
  ...(await import('./brewDraft')),
  ...(await import('./brewForm')),
  ...(await import('./brewTimer')),
  ...(await import('./saveBrew')),
  brews: (await import('./synced/brewLogs')).brewLogs,
});
let lib: Awaited<ReturnType<typeof load>>;
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const at = { bagId: '', brewerId: '' };

beforeEach(async () => {
  localStorage.clear();
  vi.resetModules();
  lib = await load();
  const coffeeId = lib.addCoffee({ name: 'Kenya', roaster: 'Lantern' });
  at.bagId = lib.addBag({
    coffeeId,
    initialWeightGrams: 250,
    currency: 'EUR',
    openedDate: '2026-12-01',
  });
  at.brewerId = lib.addBrewer({ name: 'Machine', archetype: 'espresso' });
});

/** A brew of 18 g in the logger, timed and paused. */
function draft(id: string): BrewDraft {
  const empty = Object.fromEntries(
    Object.keys(lib.brewDraftSchema.shape.filled.shape).map((key) => [key, null]),
  );
  const made = lib.brewDraftSchema.parse({
    id,
    brew: { bag: at.bagId, brewer: at.brewerId },
    archetype: 'espresso',
    filled: {
      ...empty,
      ...at,
      grinderId: null,
      drinkStyle: 'straight_espresso',
      groundFrozen: false,
      slowFed: false,
      temperatureMode: 'hot',
      servings: 1,
      doseGrams: 18,
      yieldGrams: 36,
    },
    typed: { doseGrams: 18 },
    basis: null,
    burrsSwapped: false,
    recommended: null,
    last: { brewTimeSeconds: null, preInfusionSeconds: null },
    timedByHand: null,
  });
  lib.putBrewDraft('new', made);
  lib.startBrewTimer('espresso', made.brew);
  lib.pauseBrewTimer();
  return made;
}
const SAVED = '01a2ae4d-9f19-71a6-b42b-70b308ef0e07';

it('puts away a kept brew that is saved already, with its timer', async () => {
  lib.logBrew({ ...at, id: SAVED, brewedAt: '2026-12-10T07:30:00.000Z', doseGrams: 18 });
  draft(SAVED);
  lib.dropSavedDraft();
  await settle();
  expect(lib.getBrewDraft('new')).toBeNull();
  expect(lib.getBrewTimer()).toBeNull();
});

it('leaves one that is not saved, and what its Save does with it', async () => {
  const made = draft(SAVED);
  lib.dropSavedDraft();
  await settle();
  expect(lib.getBrewDraft('new')?.id).toBe(SAVED);
  expect(lib.getBrewTimer()).not.toBeNull();
  expect(lib.saveNewBrew(made, true, () => {})).toBe(true);
  await settle();
  expect(lib.brews.has(SAVED)).toBe(true);
  // The next one is another brew, whatever the first look was after.
  draft('01a2ae4d-9f19-71a6-b42b-70b308ef0e08');
  await settle();
  expect(lib.getBrewTimer()).not.toBeNull();
});
