import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  toast: Object.assign(vi.fn(), { dismiss: vi.fn() }),
}));
vi.mock('sonner', () => ({ toast: mocks.toast }));
vi.mock('./haptics', () => ({ haptics: new Proxy({}, { get: () => () => {} }) }));
vi.mock('./auth', () => ({ getSignedInUser: () => ({ id: 'ada' }) }));
vi.mock('./syncedCollection', async () =>
  (await import('@/test/memoryCollections')).syncedCollectionMock(),
);
vi.mock('./collections', async () => (await import('@/test/memoryCollections')).collectionsMock());

let actions: typeof import('./bagActions');
let bags: typeof import('./synced/bags').bags;
let coffees: typeof import('./synced/coffees').coffees;
let portions: typeof import('./synced/freezeIntervals').freezeIntervals;
let sheets: typeof import('./cellarSheets');
let view: typeof import('./detailView');

beforeEach(async () => {
  vi.clearAllMocks();
  vi.resetModules();
  actions = await import('./bagActions');
  ({ bags } = await import('./synced/bags'));
  ({ coffees } = await import('./synced/coffees'));
  ({ freezeIntervals: portions } = await import('./synced/freezeIntervals'));
  sheets = await import('./cellarSheets');
  view = await import('./detailView');
});

const add = (openedDate: string | null = '2026-12-01') =>
  actions.addNewBag(
    { name: 'Kenya' },
    { initialWeightGrams: 250, currency: 'EUR', openedDate },
  ) as string;

const lastToast = () => mocks.toast.mock.lastCall as [string, { action: { onClick(): void } }];
const said = () => lastToast()[0];
const undo = () => lastToast()[1].action.onClick();
/** The counter, what is frozen in each portion still in the freezer, and the status. */
function beans(id: string) {
  const own = [...portions.values()].filter(({ bagId }) => bagId === id);
  const bag = bags.get(id);
  const frozen = own.filter(({ thawedAt }) => thawedAt === null);
  return [bag?.remainingWeightGrams, frozen.map(({ weightGrams }) => weightGrams), bag?.status];
}

describe('what a tap does and says, and its Undo', () => {
  it('freezes and says where the beans are', () => {
    const id = add();
    actions.freeze(id, 100, 'Second jar');
    expect(said()).toBe('Froze 100 g: 150 g + 100 g frozen');
    expect(beans(id)).toEqual([150, [100], 'active']);
    undo();
    expect(beans(id)).toEqual([250, [], 'active']);
  });

  it('freezes all of it', () => {
    const id = add();
    actions.freeze(id);
    expect(said()).toBe('Froze 250 g: 250 g frozen');
    expect(beans(id)).toEqual([0, [250], 'frozen']);
    undo();
    expect(beans(id)).toEqual([250, [], 'active']);
  });

  it('thaws all or some of a portion', () => {
    const id = add();
    actions.freeze(id, 100);
    const [portion] = [...portions.keys()] as string[];
    actions.thaw(portion as string, 40);
    expect(said()).toBe('Thawed 40 g: 190 g + 60 g frozen');
    undo();
    // Back in the freezer as a portion of its own.
    expect(beans(id)[0]).toBe(150);
    expect((beans(id)[1] as number[]).toSorted()).toEqual([40, 60]);
  });

  it('leaves what a later change moved when a freeze is undone', () => {
    const id = add();
    actions.freeze(id, 100);
    const freezing = lastToast()[1].action.onClick;
    actions.thaw([...portions.keys()][0] as string);
    freezing();
    expect(beans(id)).toEqual([250, [], 'active']);
  });

  it('undoes a weight by its difference, so beans that left since stay gone', () => {
    const id = add();
    actions.adjustWeight(id, 200);
    expect(said()).toBe('Kenya: now 200 g');
    const adjusting = lastToast()[1].action.onClick;
    actions.freeze(id, 50);
    adjusting();
    expect(beans(id)).toEqual([200, [50], 'active']);
  });

  it('says nothing of a weight that is the same', () => {
    const id = add();
    mocks.toast.mockClear();
    actions.adjustWeight(id, 250);
    expect(mocks.toast).not.toHaveBeenCalled();
  });

  it('opens, finishes and reopens a bag', () => {
    const id = add(null);
    expect(beans(id)[2]).toBe('resting');
    actions.openBag(id);
    expect(beans(id)[2]).toBe('active');
    undo();
    expect(beans(id)[2]).toBe('resting');

    actions.finishBag(id);
    expect(said()).toBe('Finished Kenya');
    expect(beans(id)).toEqual([250, [], 'finished']);
    undo();
    expect(beans(id)[2]).toBe('resting');
    actions.finishBag(id);
    actions.reopenBag(id);
    expect(said()).toBe('Reopened Kenya: 250 g');
    expect(beans(id)[2]).toBe('resting');
  });

  it('asks before it finishes a bag with beans in the freezer', () => {
    const id = add();
    actions.freeze(id, 100);
    actions.finishBag(id);
    expect(sheets.cellarSheet.get()).toEqual({ kind: 'finish', id });
    expect(beans(id)[2]).toBe('active');
    actions.finishNow(id);
    expect(beans(id)[2]).toBe('finished');
  });
});

describe('a new bag', () => {
  it('takes its coffee with it when it is undone, and closes its view', () => {
    const id = add();
    expect(said()).toBe('Added Kenya, 250 g');
    expect(coffees.size).toBe(1);
    view.openDetail({ kind: 'bag', id });
    undo();
    expect([bags.size, coffees.size]).toEqual([0, 0]);
    expect(view.openedDetail.get()).toBeNull();
  });

  it('stays when something was brewed from it before its Undo', async () => {
    const id = add();
    const { brewLogs } = await import('./synced/brewLogs');
    const { logBrew } = await import('./brews');
    const { addBrewer } = await import('./brewers');
    const brewerId = addBrewer({ name: 'V60', archetype: 'pour_over' });
    logBrew({ bagId: id, brewerId, brewedAt: '2026-12-10T07:30:00.000Z', doseGrams: 15 });
    undo();
    expect([bags.size, coffees.size, brewLogs.size]).toEqual([1, 1, 1]);
  });

  it('leaves a coffee that was there, or that has another bag by then', () => {
    const first = add();
    const undoFirst = lastToast()[1].action.onClick;
    const coffeeId = bags.get(first)?.coffeeId as string;
    actions.addNewBag(coffeeId, { initialWeightGrams: 1000, currency: 'EUR', openedDate: null });
    undoFirst();
    expect([bags.size, coffees.size]).toEqual([1, 1]);
    undo();
    expect([bags.size, coffees.size]).toEqual([0, 1]);
  });
});

it('archives a coffee and brings it back', () => {
  const coffeeId = bags.get(add())?.coffeeId as string;
  actions.archiveCoffee(coffeeId, true);
  expect(coffees.get(coffeeId)?.archivedAt).not.toBeNull();
  undo();
  expect(coffees.get(coffeeId)?.archivedAt).toBeNull();
});

it('takes the toast of a deleted bag away, whose Undo has nothing to undo', () => {
  const id = add();
  actions.removeBag(id);
  expect(bags.has(id)).toBe(false);
  expect(mocks.toast.dismiss).toHaveBeenCalledWith(`cellar-${id}`);
});
