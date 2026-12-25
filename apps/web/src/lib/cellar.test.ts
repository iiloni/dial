import type { PendingMutation } from '@tanstack/react-db';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ZodObject } from 'zod';
import type { Predict } from './collections';
import type { WriteRules } from './syncedCollection';

type Definition = WriteRules & {
  id: string;
  version: number;
  schema: ZodObject;
  key: (row: object) => string;
};

/**
 * The operations on gear and the cellar over collections in memory. `write` keeps every change on
 * screen as an unsent one does, and hands what would be sent to `sent`. `collections.test.ts` tests
 * the real one, and `e2e/cellar-sync.spec.ts` that the server then has what a device showed.
 */
const mocks = vi.hoisted(() => ({
  sent: [] as unknown[][],
  rules: new Map<string, unknown>(),
}));

vi.mock('./api', () => ({
  api: new Proxy(
    {},
    {
      get:
        (_, name: string) =>
        (...values: unknown[]) => {
          mocks.sent.push([name, ...values]);
        },
    },
  ),
}));
vi.mock('./syncedCollection', async () => {
  const { createCollection } = await import('@tanstack/react-db');
  return {
    syncedCollection: ({ id, schema, key, version: _, ...rules }: Definition) => {
      mocks.rules.set(id, rules);
      return createCollection({
        id,
        schema,
        getKey: key,
        startSync: true,
        sync: { sync: ({ markReady }: { markReady: () => void }) => markReady() },
      });
    },
  };
});
vi.mock('./collections', async () => {
  const { createTransaction } = await import('@tanstack/react-db');
  const { appliedChanges } = await import('./writeRequests');
  return {
    write(mutate: (predict: Predict) => void) {
      const transaction = createTransaction({ autoCommit: false, mutationFn: async () => {} });
      const predicted = new Set<string>();
      transaction.mutate(() =>
        mutate((change) => {
          const before = new Set(transaction.mutations.map(({ globalKey }) => globalKey));
          change();
          for (const { globalKey } of transaction.mutations)
            if (!before.has(globalKey)) predicted.add(globalKey);
        }),
      );
      const own = transaction.mutations.filter(({ globalKey }) => !predicted.has(globalKey));
      if (predicted.size > 0 && own.length === 0) throw new Error('Nothing is sent.');
      for (const mutation of own as unknown as PendingMutation[]) {
        const rules = mocks.rules.get(mutation.collection.id) as WriteRules;
        const key = String(mutation.key);
        // The outbox keeps a change as JSON.
        const kept = JSON.parse(
          JSON.stringify({ changes: mutation.changes, modified: mutation.modified }),
        );
        if (mutation.type === 'insert') rules.requests.insert?.(kept.modified);
        else if (mutation.type === 'delete') rules.requests.delete?.(key, mutation.original);
        else rules.requests.update?.(key, appliedChanges(rules, { ...kept, type: 'update' }));
      }
      return transaction;
    },
  };
});

let cellar: typeof import('./bags') &
  typeof import('./brewers') &
  typeof import('./coffees') &
  typeof import('./grinders');
let rows: {
  bags: typeof import('./synced/bags').bags;
  portions: typeof import('./synced/freezeIntervals').freezeIntervals;
  grinders: typeof import('./synced/grinders').grinders;
  events: typeof import('./synced/burrZeroEvents').burrZeroEvents;
  brewers: typeof import('./synced/brewers').brewers;
  coffees: typeof import('./synced/coffees').coffees;
};

beforeEach(async () => {
  mocks.sent.length = 0;
  vi.resetModules();
  cellar = {
    ...(await import('./bags')),
    ...(await import('./brewers')),
    ...(await import('./coffees')),
    ...(await import('./grinders')),
  };
  rows = {
    bags: (await import('./synced/bags')).bags,
    portions: (await import('./synced/freezeIntervals')).freezeIntervals,
    grinders: (await import('./synced/grinders')).grinders,
    events: (await import('./synced/burrZeroEvents')).burrZeroEvents,
    brewers: (await import('./synced/brewers')).brewers,
    coffees: (await import('./synced/coffees')).coffees,
  };
});

/** What was sent since the last time. */
const sent = () => mocks.sent.splice(0);
const anyTime = expect.stringMatching(/^\d{4}-.*Z$/);

function aBag(values: object = {}) {
  const coffeeId = cellar.addCoffee({ name: 'Kenya' });
  const bag = { coffeeId, initialWeightGrams: 250, currency: 'EUR', openedDate: '2026-12-01' };
  const id = cellar.addBag({ ...bag, ...values });
  sent();
  return id;
}
/** Where the beans of a bag are, as its counter, its portions and its status. */
function beans(id: string) {
  const bag = rows.bags.get(id)!;
  const portions = [...rows.portions.values()].filter(({ bagId }) => bagId === id);
  return [
    bag.remainingWeightGrams,
    portions.map(({ weightGrams, thawedAt }) => `${thawedAt ? 'thawed' : 'frozen'} ${weightGrams}`),
    bag.status,
  ];
}

describe('gear', () => {
  const scale = { scaleMin: 0, scaleMax: 40, scaleStep: 1 };

  it('sends a new grinder with only the fields a create takes', () => {
    const id = cellar.addGrinder({ name: ' Niche ', ...scale, isDefault: true });
    expect(sent()).toEqual([
      [
        'createGrinder',
        {
          id,
          name: 'Niche',
          brand: null,
          model: null,
          burrNote: null,
          ...scale,
          scaleDirection: 'lower_is_finer',
          defaultSlowFed: false,
          isDefault: true,
        },
      ],
    ]);
  });

  it('moves the default mark in one request', () => {
    const one = cellar.addGrinder({ name: 'One', ...scale, isDefault: true });
    const two = cellar.addGrinder({ name: 'Two', ...scale, isDefault: true });
    expect(rows.grinders.get(one)!.isDefault).toBe(false);
    sent();
    cellar.updateGrinder(one, { isDefault: true });
    expect(sent()).toEqual([['updateGrinder', one, { isDefault: true }]]);
    expect(rows.grinders.get(two)!.isDefault).toBe(false);
    cellar.updateGrinder(one, { isDefault: true });
    expect(sent()).toEqual([]);
  });

  it('keeps a default brewer for each archetype', () => {
    const add = (archetype: 'espresso' | 'pour_over') =>
      cellar.addBrewer({ name: archetype, archetype, isDefaultForArchetype: true });
    const [press, first, second] = [add('espresso'), add('pour_over'), add('pour_over')];
    const marked = () =>
      [...rows.brewers.values()].filter((row) => row.isDefaultForArchetype).map(({ id }) => id);
    expect(marked().sort()).toEqual([press, second].sort());
    sent();
    cellar.updateBrewer(first, { isDefaultForArchetype: true });
    expect(marked().sort()).toEqual([press, first].sort());
    expect(sent()).toEqual([['updateBrewer', first, { isDefaultForArchetype: true }]]);
    cellar.deleteBrewer(first);
    expect(sent()).toEqual([['deleteBrewer', first]]);
  });

  it('sends a scale whole, and archiving as a flag', () => {
    const id = cellar.addGrinder({ name: 'One', ...scale });
    sent();
    const whole = { ...scale, scaleMax: 50, scaleDirection: 'lower_is_finer' as const };
    cellar.updateGrinder(id, whole);
    cellar.updateGrinder(id, { archived: true });
    expect(rows.grinders.get(id)!.archivedAt).toEqual(anyTime);
    // It is archived already, so there is nothing to send.
    cellar.updateGrinder(id, { archived: true });
    cellar.updateGrinder(id, { archived: false });
    expect(rows.grinders.get(id)!.archivedAt).toBeNull();
    expect(sent()).toEqual([
      ['updateGrinder', id, whole],
      ['updateGrinder', id, { archived: true }],
      ['updateGrinder', id, { archived: false }],
    ]);
  });

  it('takes a grinder’s log away with it, and no other', () => {
    const [one, two] = [1, 2].map((n) => cellar.addGrinder({ name: `${n}`, ...scale }));
    const log = { eventType: 'adjust_zero', occurredAt: '2026-12-01T08:00:00.000Z' } as const;
    cellar.addBurrZeroEvent({ ...log, grinderId: one!, zeroOffsetDelta: 1.5 });
    const kept = cellar.addBurrZeroEvent({ ...log, grinderId: two! });
    expect(sent().at(-1)).toEqual([
      'createBurrZeroEvent',
      { ...log, id: kept, grinderId: two, zeroOffsetDelta: null, burrLabel: null, note: null },
    ]);
    cellar.deleteGrinder(one!);
    expect(sent()).toEqual([['deleteGrinder', one]]);
    expect([...rows.events.keys()]).toEqual([kept]);
    // The server would refuse it, which offline shows only later.
    expect(() => cellar.updateBurrZeroEvent(kept, { burrLabel: 'SSP' })).toThrow('other type');
    cellar.updateBurrZeroEvent(kept, { zeroOffsetDelta: -0.4 });
    cellar.deleteBurrZeroEvent(kept);
    expect(sent()).toEqual([
      ['updateBurrZeroEvent', kept, { zeroOffsetDelta: -0.4 }],
      ['deleteBurrZeroEvent', kept],
    ]);
  });
});

describe('the cellar', () => {
  it('sends the fields of a coffee that are one field together', () => {
    const id = cellar.addCoffee({
      name: 'Blend',
      caffeineClass: 'custom',
      customCaffeineFraction: 0.01,
      peakStartDays: 5,
      peakEndDays: 20,
    });
    sent();
    cellar.updateCoffee(id, { caffeineClass: 'custom', customCaffeineFraction: 0.02 });
    cellar.updateCoffee(id, { peakStartDays: 5, peakEndDays: 30 });
    cellar.updateCoffee(id, { origins: ['Peru', 'peru'], archived: true });
    expect(sent()).toEqual([
      ['updateCoffee', id, { caffeineClass: 'custom', customCaffeineFraction: 0.02 }],
      ['updateCoffee', id, { peakStartDays: 5, peakEndDays: 30 }],
      ['updateCoffee', id, { origins: ['Peru'], archived: true }],
    ]);
    cellar.deleteCoffee(id);
    expect(rows.coffees.size).toBe(0);
  });

  it('opens, weighs, finishes and reopens a bag, and never sends its status', () => {
    const id = aBag({ openedDate: null });
    expect(beans(id)).toEqual([250, [], 'resting']);
    cellar.updateBag(id, { openedDate: '2026-12-20' });
    expect(beans(id)).toEqual([250, [], 'active']);
    cellar.updateBag(id, { remainingWeightGrams: 99.96 });
    cellar.updateBag(id, { finished: true });
    expect(beans(id)).toEqual([100, [], 'finished']);
    cellar.updateBag(id, { finished: false });
    cellar.updateBag(id, { priceCents: 1500, currency: 'EUR' });
    expect(beans(id)).toEqual([100, [], 'active']);
    expect(sent()).toEqual([
      ['updateBag', id, { openedDate: '2026-12-20' }],
      ['updateBag', id, { remainingWeightGrams: 100 }],
      ['updateBag', id, { finished: true }],
      ['updateBag', id, { finished: false }],
      ['updateBag', id, { priceCents: 1500, currency: 'EUR' }],
    ]);
  });

  it('freezes a part or everything, and says which', () => {
    const id = aBag();
    const part = cellar.freezeBag(id, { weightGrams: 100, note: 'Jar' });
    expect(beans(id)).toEqual([150, ['frozen 100'], 'active']);
    const rest = cellar.freezeBag(id);
    expect(beans(id)).toEqual([0, ['frozen 100', 'frozen 150'], 'frozen']);
    expect(cellar.freezeBag(id)).toBeNull();
    const frozenAt = anyTime;
    expect(sent()).toEqual([
      ['createFreezeInterval', { id: part, bagId: id, frozenAt, weightGrams: 100, note: 'Jar' }],
      ['createFreezeInterval', { id: rest, bagId: id, frozenAt, note: null }],
    ]);
  });

  it('asks for the weight that was wanted, also when this device has less', () => {
    const id = aBag({ remainingWeightGrams: 30 });
    cellar.freezeBag(id, { weightGrams: 100 });
    expect(beans(id)).toEqual([0, ['frozen 30'], 'frozen']);
    expect(sent()[0]?.[1]).toMatchObject({ weightGrams: 100 });
  });

  it('thaws, refreezes and undoes a freeze with a request each', () => {
    const id = aBag();
    const portion = cellar.freezeBag(id, { weightGrams: 100 })!;
    const { frozenAt } = rows.portions.get(portion)!;
    sent();
    expect(cellar.thawPortion(portion)).toBe(portion);
    expect(beans(id)).toEqual([250, ['thawed 100'], 'active']);
    expect(rows.portions.get(portion)!.thawShare).toBe(0.4);
    expect(cellar.thawPortion(portion)).toBeNull();
    cellar.refreezePortion(portion);
    expect(beans(id)).toEqual([150, ['frozen 100'], 'active']);
    cellar.deletePortion(portion);
    expect(beans(id)).toEqual([250, [], 'active']);
    expect(sent()).toEqual([
      ['updateFreezeInterval', portion, { frozenAt, thawedAt: anyTime }],
      ['updateFreezeInterval', portion, { frozenAt, thawedAt: null }],
      ['deleteFreezeInterval', portion],
    ]);
  });

  it('thaws a part as a portion of its own', () => {
    const id = aBag();
    const portion = cellar.freezeBag(id, { weightGrams: 100, note: 'Jar' })!;
    sent();
    const part = cellar.thawPortion(portion, 30);
    expect(beans(id)).toEqual([180, ['frozen 70', 'thawed 30'], 'active']);
    expect(rows.portions.get(part!)).toMatchObject({ note: 'Jar', thawShare: 0.1667 });
    expect(sent()).toEqual([
      [
        'createFreezeInterval',
        { id: part, splitFrom: portion, thawedAt: anyTime, weightGrams: 30 },
      ],
    ]);
    // All of it, or more, is the portion itself.
    expect(cellar.thawPortion(portion, 70.01)).toBe(portion);
    expect(sent()).toEqual([
      ['updateFreezeInterval', portion, { frozenAt: anyTime, thawedAt: anyTime }],
    ]);
    cellar.refreezePortion(part!);
    expect(beans(id)).toEqual([220, ['thawed 70', 'frozen 30'], 'active']);
  });

  it('leaves an empty portion open when some of it is asked for', () => {
    const id = aBag();
    const portion = cellar.freezeBag(id, { weightGrams: 100 })!;
    cellar.thawPortion(portion);
    cellar.updateBag(id, { remainingWeightGrams: 0 });
    cellar.refreezePortion(portion);
    expect(rows.portions.get(portion)).toMatchObject({ weightGrams: 0, thawedAt: null });
    sent();
    expect(cellar.thawPortion(portion, 5)).toBeNull();
    expect(rows.portions.get(portion)?.thawedAt).toBeNull();
    expect(sent()).toEqual([]);
  });

  it('corrects dates and notes without moving weight', () => {
    const id = aBag();
    const portion = cellar.freezeBag(id, { weightGrams: 100 })!;
    cellar.thawPortion(portion);
    sent();
    const dates = { frozenAt: '2026-11-01T08:00:00.000Z', thawedAt: '2026-11-05T08:00:00.000Z' };
    cellar.updatePortion(portion, dates);
    cellar.updatePortion(portion, { note: 'Top shelf' });
    expect(beans(id)).toEqual([250, ['thawed 100'], 'active']);
    expect(sent()).toEqual([
      ['updateFreezeInterval', portion, dates],
      ['updateFreezeInterval', portion, { note: 'Top shelf' }],
    ]);
  });

  it('thaws a portion that a clock ahead of this one froze', () => {
    const id = aBag();
    const portion = cellar.freezeBag(id, { weightGrams: 100 })!;
    const ahead = '2999-01-01T00:00:00.000Z';
    cellar.updatePortion(portion, { frozenAt: ahead, thawedAt: null });
    sent();
    cellar.thawPortion(portion);
    expect(sent()).toEqual([
      ['updateFreezeInterval', portion, { frozenAt: ahead, thawedAt: ahead }],
    ]);
  });

  it('takes the portions of a bag away with it', () => {
    const [id, other] = [aBag(), aBag()];
    cellar.freezeBag(id, { weightGrams: 100 });
    const kept = cellar.freezeBag(other);
    sent();
    cellar.deleteBag(id);
    expect(sent()).toEqual([['deleteBag', id]]);
    expect([...rows.portions.keys()]).toEqual([kept]);
    expect([...rows.bags.keys()]).toEqual([other]);
  });
});
