import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ toast: Object.assign(vi.fn(), { dismiss: vi.fn() }) }));
vi.mock('sonner', () => ({ toast: mocks.toast }));
const felt = vi.hoisted((): string[] => []);
vi.mock('./haptics', () => ({
  haptics: new Proxy({}, { get: (_, name) => () => felt.push(String(name)) }),
}));
vi.mock('./auth', () => ({ getSignedInUser: () => ({ id: 'me' }) }));
vi.mock('./syncedCollection', async () =>
  (await import('@/test/memoryCollections')).syncedCollectionMock(),
);
vi.mock('./collections', async () => (await import('@/test/memoryCollections')).collectionsMock());

let actions: typeof import('./gearActions');
let lib: typeof import('./bags') & typeof import('./coffees') & typeof import('./brews');
let grinders: typeof import('./synced/grinders').grinders;
let brewers: typeof import('./synced/brewers').brewers;
let log: typeof import('./synced/burrZeroEvents').burrZeroEvents;
let view: typeof import('./detailView');

beforeEach(async () => {
  vi.clearAllMocks();
  vi.resetModules();
  actions = await import('./gearActions');
  lib = {
    ...(await import('./bags')),
    ...(await import('./coffees')),
    ...(await import('./brews')),
  };
  ({ grinders } = await import('./synced/grinders'));
  ({ brewers } = await import('./synced/brewers'));
  ({ burrZeroEvents: log } = await import('./synced/burrZeroEvents'));
  view = await import('./detailView');
});

const scale = { scaleMin: 0, scaleMax: 40, scaleStep: 1 };
const grinder = (name: string, rest: object = {}) =>
  actions.addNewGrinder({ name, ...scale, ...rest });
const brewer = (name: string, rest: object = {}) =>
  actions.addNewBrewer({ name, archetype: 'pour_over', ...rest });
function brewWith(brewerId: string, grinderId: string | null = null) {
  const bagId = lib.addBag({
    coffeeId: lib.addCoffee({ name: 'Kenya' }),
    initialWeightGrams: 250,
    currency: 'EUR',
  });
  return lib.logBrew({
    bagId,
    brewerId,
    grinderId,
    grindSetting: 20,
    brewedAt: '2026-12-20T08:00:00.000Z',
    doseGrams: 18,
    temperatureMode: 'hot',
    drinkStyle: 'filter_black',
  });
}

type Toast = [string, { action: { label: string; onClick(): void } }];
const lastToast = () => mocks.toast.mock.lastCall as Toast;
const said = () => lastToast()[0];
const undo = () => lastToast()[1].action.onClick();

describe('adding', () => {
  it('can be undone, and closes its view', () => {
    const id = grinder('Niche');
    expect(said()).toBe('Added Niche');
    view.openedDetail.set({ kind: 'grinder', id });
    undo();
    expect(grinders.has(id)).toBe(false);
  });

  it('is not undone once it has been brewed with', () => {
    const id = brewer('V60');
    const { onClick } = lastToast()[1].action;
    brewWith(id);
    onClick();
    expect(brewers.has(id)).toBe(true);
  });
});

describe('putting away', () => {
  it('archives and brings back, each with Undo', () => {
    const id = brewer('V60');
    actions.archiveGear('brewer', id, true);
    expect(said()).toBe('Archived V60');
    expect(brewers.get(id)?.archivedAt).not.toBeNull();
    undo();
    expect(brewers.get(id)?.archivedAt).toBeNull();
    actions.archiveGear('brewer', id, true);
    actions.archiveGear('brewer', id, false);
    expect(said()).toBe('V60 is back in use');
    undo();
    expect(brewers.get(id)?.archivedAt).not.toBeNull();
  });

  it('deletes what no brew was made with', () => {
    const id = grinder('Niche');
    actions.removeGear('grinder', id);
    expect(grinders.has(id)).toBe(false);
  });

  it('keeps what has been brewed with meanwhile, and offers Archive', () => {
    const ids = { grinder: grinder('Niche'), brewer: brewer('V60') };
    brewWith(ids.brewer, ids.grinder);
    for (const [kind, rows] of [
      ['grinder', grinders],
      ['brewer', brewers],
    ] as const) {
      actions.removeGear(kind, ids[kind]);
      expect(rows.has(ids[kind])).toBe(true);
      expect(said()).toMatch(/has brews now, so it stays$/);
      lastToast()[1].action.onClick();
      expect(rows.get(ids[kind])?.archivedAt).not.toBeNull();
    }
  });
});

describe('the default', () => {
  const marked = () => [...grinders.values()].filter((row) => row.isDefault).map((row) => row.name);

  it('moves, and Undo gives it back to the one that had it', () => {
    const [first, second] = [grinder('A'), grinder('B')];
    actions.makeDefaultGrinder(second);
    expect(marked()).toEqual(['B']);
    undo();
    expect(marked()).toEqual([]);
    actions.makeDefaultGrinder(first);
    actions.makeDefaultGrinder(second);
    undo();
    expect(marked()).toEqual(['A']);
  });

  it('stays with one that got it since', () => {
    const [first, second] = [grinder('A'), grinder('B')];
    actions.makeDefaultGrinder(first);
    const { onClick } = lastToast()[1].action;
    actions.makeDefaultGrinder(second);
    onClick();
    expect(marked()).toEqual(['B']);
  });

  it('is one for each archetype', () => {
    const ids = [brewer('V60'), brewer('Moka', { archetype: 'stovetop' }), brewer('Chemex')];
    for (const id of ids) actions.makeDefaultBrewer(id);
    const names = () =>
      [...brewers.values()]
        .filter((row) => row.isDefaultForArchetype)
        .map((row) => row.name)
        .sort();
    expect(names()).toEqual(['Chemex', 'Moka']);
    undo();
    expect(names()).toEqual(['Moka', 'V60']);
  });
});

describe('the log', () => {
  const entry = {
    occurredAt: '2026-12-20T08:00:00.000Z',
    zeroOffsetDelta: null,
    burrLabel: null,
    note: null,
  };

  it('says what was logged, and takes it back', () => {
    const grinderId = grinder('Niche');
    actions.logBurrEvent({ ...entry, grinderId, eventType: 'swap_burrs', burrLabel: 'SSP' });
    expect(said()).toBe('Swapped burrs');
    undo();
    expect(log.size).toBe(0);
    actions.logBurrEvent({ ...entry, grinderId, eventType: 'adjust_zero', zeroOffsetDelta: -0.4 });
    expect(said()).toBe('Adjusted zero point, −0.4');
  });

  it('brings a deleted entry back as it was', () => {
    const grinderId = grinder('Niche');
    const values = { ...entry, grinderId, eventType: 'adjust_zero' as const, zeroOffsetDelta: 1.5 };
    actions.logBurrEvent({ ...values, note: 'Cleaned' });
    felt.length = 0;
    actions.removeLogEntry([...log.keys()][0] as string);
    expect(felt).toEqual(['warning']);
    expect(log.size).toBe(0);
    undo();
    expect([...log.values()]).toMatchObject([{ ...values, note: 'Cleaned' }]);
  });

  it('changes no brew', async () => {
    const { brewLogs } = await import('./synced/brewLogs');
    const grinderId = grinder('Niche');
    const id = brewWith(brewer('V60'), grinderId);
    const before = { ...brewLogs.get(id) };
    actions.logBurrEvent({ ...entry, grinderId, eventType: 'adjust_zero', zeroOffsetDelta: 1.5 });
    actions.logBurrEvent({ ...entry, grinderId, eventType: 'swap_burrs' });
    expect(brewLogs.get(id)).toMatchObject({
      grindSetting: before.grindSetting,
      updatedAt: before.updatedAt,
    });
  });
});
