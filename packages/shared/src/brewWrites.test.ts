import { describe, expect, it } from 'vitest';
import type { BrewLog, UpdateBrew } from './brews';
import { createBrewSchema, updateBrewSchema } from './brews';
import {
  type BrewedBag,
  type BrewedPortion,
  type BrewRows,
  planBrew,
  planBrewEdit,
} from './brewWrites';
import { roundTo } from './engine/rounding';
import type { Archetype, BagStatus, CaffeineClass } from './lists';
import { seededRandom, seedParts } from './testRandom';
import { bagAfter, freezeFromCounter, frozenWeight, movePortion, splitPortion } from './weights';

const ids = (digit: number) =>
  Array.from({ length: 9 }, (_, n) => `01a2ac89-000${digit}-7000-8000-00000000000${n}`);
const [BAG, OTHER, UNOPENED] = ids(1) as [string, string, string];
const [KENYA, DECAF] = ids(2) as [string, string];
const [MACHINE, V60] = ids(3) as [string, string];
const [NICHE, ENCORE, GONE] = ids(4) as [string, string, string];
const [JAR, PART, TIN] = ids(5) as [string, string, string];
const [A, B, C] = ids(6) as [string, string, string];

const zone = 'America/New_York';
const now = new Date('2026-12-20T15:00:00.000Z');
const FROZEN = '2026-12-02T15:00:00.000Z';
const THAWED = '2026-12-12T15:00:00.000Z';
const BREWED = '2026-12-16T13:00:00.000Z';

type Bag = BrewedBag & { status: BagStatus };
type Portion = BrewedPortion & { bagId: string };
type Entry = ReturnType<typeof planBrew>['entry'] & { servings: number };
type Brew = Omit<BrewLog, 'loggedBy' | 'createdAt' | 'updatedAt'>;

/** A bar that stores what a write makes, as the server does and a device shows it. */
function bar() {
  const coffee = (name: string, caffeineClass: CaffeineClass) => ({
    name,
    roaster: name === 'Kenya' ? 'Lantern' : null,
    caffeineClass,
    customCaffeineFraction: null,
  });
  const coffees = new Map([
    [KENYA, coffee('Kenya', 'arabica')],
    [DECAF, coffee('Night Shift', 'decaf')],
  ]);
  const brewer = (name: string, archetype: Archetype) => ({
    name,
    archetype,
    extractionFactorOverride: null,
  });
  const brewers = new Map([
    [MACHINE, brewer('Machine', 'espresso')],
    [V60, brewer('V60', 'pour_over')],
  ]);
  const grinders = new Map([
    [NICHE, { name: 'Niche' }],
    [ENCORE, { name: 'Encore' }],
  ]);
  const bag = (id: string, coffeeId: string, changes: Partial<Bag> = {}): [string, Bag] => [
    id,
    {
      id,
      coffeeId,
      roastDate: '2026-12-01',
      openedDate: '2026-12-05',
      initialWeightGrams: 250,
      remainingWeightGrams: 250,
      priceCents: 2200,
      finishedAt: null,
      status: 'active',
      ...changes,
    },
  ];
  const bags = new Map([
    bag(BAG, KENYA),
    bag(OTHER, DECAF, { roastDate: null, priceCents: null }),
    bag(UNOPENED, DECAF, { openedDate: null, status: 'resting' }),
  ]);
  const portions = new Map<string, Portion>();
  const brews = new Map<string, Brew>();
  const entries = new Map<string, Entry>();

  const portionsOf = (bagId: string) => [...portions.values()].filter((p) => p.bagId === bagId);
  const rows: BrewRows = {
    cellar: (id) => ({ bag: bags.get(id)!, portions: portionsOf(id) }),
    coffee: (id) => coffees.get(id)!,
    brewer: (id) => brewers.get(id)!,
    grinder: (id) => grinders.get(id),
  };
  const set = <T extends object>(map: Map<string, T>, id: string, changes: object) =>
    map.set(id, { ...map.get(id)!, ...changes });
  function store(plan: ReturnType<typeof planBrew> | ReturnType<typeof planBrewEdit>) {
    for (const { id, ...changes } of plan.bags) set(bags, id, changes);
    for (const { id, ...changes } of plan.portions) set(portions, id, changes);
  }
  const portion = (id: string, bagId: string, values: Partial<Portion>) =>
    portions.set(id, {
      id,
      bagId,
      frozenAt: FROZEN,
      thawedAt: null,
      thawShare: null,
      weightGrams: 0,
      ...values,
    });

  return {
    bags,
    portions,
    brews,
    entries,
    coffees,
    grinders,
    brewers,
    log(id: string, values: object = {}) {
      const base = { id, brewedAt: BREWED, bagId: BAG, brewerId: MACHINE, doseGrams: 18 };
      const sent = createBrewSchema.parse({ grinderId: NICHE, ...base, ...values });
      const plan = planBrew(sent, rows, { now, zone });
      store(plan);
      brews.set(id, plan.brew);
      entries.set(id, { ...plan.entry, servings: plan.servings });
      return plan;
    },
    edit(id: string, values: UpdateBrew) {
      const plan = planBrewEdit(brews.get(id)!, updateBrewSchema.parse(values), rows, {
        now,
        zone,
      });
      store(plan);
      set(brews, id, plan.brew);
      set(entries, id, plan.entry);
      return plan;
    },
    adjust: (id: string, remainingWeightGrams: number) =>
      set(bags, id, bagAfter({ ...bags.get(id)!, remainingWeightGrams }, portionsOf(id))),
    freeze(id: string, bagId: string, wanted?: number) {
      const frozen = freezeFromCounter(bags.get(bagId)!, portionsOf(bagId), wanted);
      if (!frozen) return;
      set(bags, bagId, frozen.bag);
      portion(id, bagId, frozen.portion);
    },
    thaw(id: string) {
      const { bagId } = portions.get(id)!;
      const moved = movePortion(bags.get(bagId)!, portionsOf(bagId), portions.get(id)!, 'counter');
      set(bags, bagId, moved.bag);
      set(portions, id, { ...moved.portion, thawedAt: portions.get(id)!.thawedAt ?? THAWED });
    },
    split(id: string, from: string, wanted: number) {
      const { bagId } = portions.get(from)!;
      const split = splitPortion(bags.get(bagId)!, portionsOf(bagId), portions.get(from)!, wanted);
      if (!split) return;
      set(bags, bagId, split.bag);
      set(portions, from, split.from);
      portion(id, bagId, { ...split.portion, thawedAt: THAWED });
    },
    /** The counter, the freezer and the status. */
    beans(id = BAG) {
      const { remainingWeightGrams, status } = bags.get(id)!;
      return [remainingWeightGrams, frozenWeight(portionsOf(id)), status];
    },
    /** What is left of a bag and what its brews took. */
    total: (id: string) =>
      roundTo(
        bags.get(id)!.remainingWeightGrams +
          frozenWeight(portionsOf(id)) +
          [...brews.values()]
            .filter(({ bagId }) => bagId === id)
            .reduce((sum, { deductedGrams }) => sum + deductedGrams, 0),
        1,
      ),
  };
}

const frozenFrom = (freezeIntervalId: string | null) => ({ groundFrozen: true, freezeIntervalId });

it('moves the weights of the worked example', () => {
  const { log, edit, freeze, thaw, split, adjust, beans, brews, portions } = bar();
  log(A);
  expect(beans()).toEqual([232, 0, 'active']);
  freeze(JAR, BAG, 100);
  expect(beans()).toEqual([132, 100, 'active']);
  log(B, frozenFrom(JAR));
  expect(beans()).toEqual([132, 82, 'active']);
  edit(B, { doseGrams: 20 });
  expect(beans()).toEqual([132, 80, 'active']);
  split(PART, JAR, 30);
  expect(portions.get(PART)!.thawShare).toBe(0.1852);
  expect(beans()).toEqual([162, 50, 'active']);
  adjust(BAG, 10);
  log(C);
  expect(brews.get(C)!.deductedGrams).toBe(10);
  expect(beans()).toEqual([0, 50, 'frozen']);
  edit(C, { deleted: true });
  expect(beans()).toEqual([10, 50, 'active']);
  edit(B, { deleted: true });
  expect(brews.get(B)!.deductedGrams).toBe(0);
  expect(beans()).toEqual([10, 70, 'active']);
  thaw(JAR);
  expect(portions.get(JAR)!.thawShare).toBe(0.875);
  expect(beans()).toEqual([80, 0, 'active']);
  edit(B, { deleted: false });
  expect(brews.get(B)!.deductedGrams).toBe(20);
  expect(beans()).toEqual([60, 0, 'active']);
});

describe('logging a brew', () => {
  it('keeps what it was made with, and makes the entry of its user', () => {
    const { log } = bar();
    const { brew, entry, servings, bags, portions } = log(A, { servings: 0.5 });
    expect(brew).toMatchObject({
      coffeeId: KENYA,
      archetype: 'espresso',
      drinkStyle: 'straight_espresso',
      deductedGrams: 18,
      snapshotCoffeeName: 'Kenya',
      snapshotRoaster: 'Lantern',
      snapshotGrinderName: 'Niche',
      snapshotBrewerName: 'Machine',
      // 08:00 in New York, 15 days after the roast date.
      snapshotEffectiveAgeDays: 15.33,
      snapshotDaysSinceOpened: 11,
      snapshotCostCents: 158,
      snapshotEstimatedCaffeineMg: 188,
      deletedAt: null,
    });
    expect(brew).not.toHaveProperty('servings');
    expect(entry).toEqual({
      consumedAt: BREWED,
      label: 'Kenya',
      caffeineMg: 188,
      deletedAt: null,
    });
    expect(servings).toBe(0.5);
    expect(bags).toEqual([
      { id: BAG, remainingWeightGrams: 232, status: 'active', openedDate: '2026-12-05' },
    ]);
    expect(portions).toEqual([]);
  });

  it('opens a bag on the day of the brew in the bar’s zone', () => {
    const { log, beans, bags } = bar();
    const { brew } = log(A, { bagId: UNOPENED, brewedAt: '2026-12-16T03:00:00.000Z' });
    expect(bags.get(UNOPENED)!.openedDate).toBe('2026-12-15');
    expect(brew.snapshotDaysSinceOpened).toBe(0);
    expect(beans(UNOPENED)).toEqual([232, 0, 'active']);
  });

  it('is never later than now, nor is what follows from its time', () => {
    const { log, bags } = bar();
    const { brew, entry } = log(A, { bagId: UNOPENED, brewedAt: '2027-05-01T00:00:00.000Z' });
    expect([brew.brewedAt, entry.consumedAt]).toEqual([now.toISOString(), now.toISOString()]);
    expect(bags.get(UNOPENED)!.openedDate).toBe('2026-12-20');
  });

  it('leaves out a grinder and a portion that are gone, and not the brew', () => {
    const { log, beans } = bar();
    const { brew, portions } = log(A, { grinderId: GONE, ...frozenFrom(GONE) });
    expect(brew).toMatchObject({
      grinderId: null,
      snapshotGrinderName: null,
      groundFrozen: true,
      freezeIntervalId: null,
    });
    expect(portions).toEqual([]);
    expect(beans()).toEqual([232, 0, 'active']);
  });

  it('takes from an open portion, and from the counter once it is thawed', () => {
    const { log, freeze, thaw, beans } = bar();
    freeze(JAR, BAG);
    expect(log(A, frozenFrom(JAR)).portions).toEqual([{ id: JAR, weightGrams: 232 }]);
    expect(beans()).toEqual([0, 232, 'frozen']);
    // Never from the other place: there is nothing on the counter.
    expect(log(B).brew.deductedGrams).toBe(0);
    thaw(JAR);
    // Touched all the same, for a device that has not heard of the thaw.
    expect(log(C, frozenFrom(JAR)).portions).toEqual([{ id: JAR, weightGrams: 232 }]);
    expect(beans()).toEqual([214, 0, 'active']);
  });

  it('has the age of the beans it was ground from', () => {
    const { log, freeze } = bar();
    freeze(JAR, BAG, 100);
    const counter = log(A).brew.snapshotEffectiveAgeDays;
    const portion = log(B, frozenFrom(JAR)).brew.snapshotEffectiveAgeDays;
    expect(counter).toBe(15.33);
    // Frozen at 10:00 on the 2nd, for 13.9167 days.
    expect(portion).toBe(2.53);
    expect(log(C, { bagId: OTHER }).brew.snapshotEffectiveAgeDays).toBeNull();
  });

  it('cuts a long name for the entry, and never inside an emoji', () => {
    const { log, coffees } = bar();
    const name = `${'x'.repeat(59)}☕️🫘`;
    coffees.set(KENYA, { ...coffees.get(KENYA)!, name });
    expect(log(A).entry.label).toBe(`${'x'.repeat(59)}☕`);
    coffees.set(KENYA, { ...coffees.get(KENYA)!, name: `${'x'.repeat(59)}🫘` });
    expect(log(B).entry.label).toBe('x'.repeat(59));
    expect(log(C).brew.snapshotCoffeeName).toBe(`${'x'.repeat(59)}🫘`);
  });
});

describe('editing a brew', () => {
  const SNAPSHOTS = {
    coffee: ['snapshotCoffeeName', 'snapshotRoaster'],
    grinder: ['snapshotGrinderName'],
    brewer: ['snapshotBrewerName'],
    age: ['snapshotEffectiveAgeDays'],
    opened: ['snapshotDaysSinceOpened'],
    cost: ['snapshotCostCents'],
    caffeine: ['snapshotEstimatedCaffeineMg'],
  } as const;

  it.each<[string, UpdateBrew, (keyof typeof SNAPSHOTS)[]]>([
    ['bag', { bagId: OTHER }, ['coffee', 'age', 'opened', 'cost', 'caffeine']],
    ['dose', { doseGrams: 20 }, ['cost', 'caffeine']],
    ['grinder', { grinderId: ENCORE }, ['grinder']],
    ['brewer', { brewerId: V60 }, ['brewer', 'caffeine']],
    ['time', { brewedAt: '2026-12-15T13:00:00.000Z' }, ['age', 'opened']],
    ['frozen field', frozenFrom(JAR), ['age']],
    ['taste', { tasteBucket: 'sour', rating: 3 }, []],
    ['deletion', { deleted: true }, []],
  ])('takes only the snapshots again that its %s is about', (_, sent, taken) => {
    const { log, edit, freeze, brews, coffees, grinders, brewers, bags } = bar();
    freeze(JAR, BAG, 100);
    log(A);
    const before = brews.get(A)!;
    // Everything it was made with has changed since.
    for (const [id, coffee] of coffees)
      coffees.set(id, {
        ...coffee,
        name: `New ${coffee.name}`,
        roaster: 'New',
        caffeineClass: 'robusta',
      });
    for (const id of grinders.keys()) grinders.set(id, { name: 'New grinder' });
    for (const [id, brewer] of brewers) brewers.set(id, { ...brewer, name: 'New brewer' });
    for (const [id, bag] of bags)
      bags.set(id, { ...bag, roastDate: '2026-11-20', openedDate: '2026-11-25', priceCents: 9900 });
    edit(A, sent);
    const after = brews.get(A)!;
    for (const [part, fields] of Object.entries(SNAPSHOTS))
      for (const field of fields) {
        const again = taken.includes(part as keyof typeof SNAPSHOTS);
        if (again) expect(after[field], field).not.toEqual(before[field]);
        else expect(after[field], field).toEqual(before[field]);
      }
  });

  it('moves it to another bag, with its weight, coffee and caffeine', () => {
    const { log, edit, freeze, beans, brews, entries, bags } = bar();
    freeze(JAR, BAG, 100);
    log(A, { ...frozenFrom(JAR), servings: 0.5 });
    const plan = edit(A, { bagId: UNOPENED });
    expect(plan.bags.map(({ id }) => id)).toEqual([BAG, UNOPENED]);
    expect(plan.portions).toEqual([{ id: JAR, weightGrams: 100 }]);
    expect(beans(BAG)).toEqual([150, 100, 'active']);
    expect(beans(UNOPENED)).toEqual([232, 0, 'active']);
    expect(bags.get(UNOPENED)!.openedDate).toBe('2026-12-16');
    // The portion is of the old bag.
    expect(brews.get(A)).toMatchObject({
      coffeeId: DECAF,
      groundFrozen: true,
      freezeIntervalId: null,
      deductedGrams: 18,
    });
    expect(entries.get(A)).toEqual({
      consumedAt: BREWED,
      label: 'Night Shift',
      caffeineMg: 14,
      servings: 0.5,
      deletedAt: null,
    });
  });

  it('moves it between the counter and the freezer', () => {
    const { log, edit, freeze, beans } = bar();
    freeze(JAR, BAG, 100);
    freeze(TIN, BAG, 10);
    log(A);
    edit(A, frozenFrom(JAR));
    expect(beans()).toEqual([140, 92, 'active']);
    const plan = edit(A, frozenFrom(TIN));
    expect(plan.brew.deductedGrams).toBe(10);
    expect(plan.portions).toEqual([
      { id: JAR, weightGrams: 100 },
      { id: TIN, weightGrams: 0 },
    ]);
    edit(A, { groundFrozen: false, freezeIntervalId: null });
    expect(beans()).toEqual([122, 110, 'active']);
  });

  it('gives back what it took, not its dose', () => {
    const { log, edit, adjust, beans, brews } = bar();
    adjust(BAG, 10);
    log(A);
    expect(beans()).toEqual([0, 0, 'active']);
    edit(A, { doseGrams: 6 });
    expect(beans()).toEqual([4, 0, 'active']);
    edit(A, { doseGrams: 30 });
    expect(brews.get(A)).toMatchObject({ doseGrams: 30, deductedGrams: 10 });
    edit(A, { deleted: true });
    expect(beans()).toEqual([10, 0, 'active']);
  });

  it('moves nothing for what is not about weight, and still changes every row', () => {
    const { log, edit, freeze, adjust, beans } = bar();
    freeze(JAR, BAG, 100);
    log(A, frozenFrom(JAR));
    // More would be taken by now.
    adjust(BAG, 5);
    const plan = edit(A, { rating: 5, notes: 'Plum' });
    expect(plan.bags).toHaveLength(1);
    expect(plan.portions).toEqual([{ id: JAR, weightGrams: 82 }]);
    expect(plan.brew).not.toHaveProperty('deductedGrams');
    expect(beans()).toEqual([5, 82, 'active']);
  });

  it('stores the fields of a deleted brew and moves no weight until it is restored', () => {
    const { log, edit, beans, brews, entries } = bar();
    log(A);
    edit(A, { deleted: true });
    const { deletedAt } = brews.get(A)!;
    edit(A, { doseGrams: 20, bagId: UNOPENED });
    expect(brews.get(A)).toMatchObject({ deductedGrams: 0, doseGrams: 20, deletedAt });
    expect([beans(BAG), beans(UNOPENED)]).toEqual([
      [250, 0, 'active'],
      [250, 0, 'resting'],
    ]);
    expect(entries.get(A)).toMatchObject({ caffeineMg: 16, deletedAt });
    edit(A, { deleted: false });
    expect(beans(UNOPENED)).toEqual([230, 0, 'active']);
    expect(brews.get(A)).toMatchObject({ deductedGrams: 20, deletedAt: null });
    expect(entries.get(A)!.deletedAt).toBeNull();
  });

  it('leaves the bag open that it opened when it is undone', () => {
    const { log, edit, beans } = bar();
    log(A, { bagId: UNOPENED });
    edit(A, { deleted: true });
    expect(beans(UNOPENED)).toEqual([250, 0, 'active']);
  });

  it('clears a recommendation about another taste, unless it comes with a new one', () => {
    const { log, edit, brews } = bar();
    const guidedRecommendation = {
      version: 1 as const,
      action: 'puck_prep' as const,
      field: null,
      from: null,
      value: null,
      steps: null,
      nextStep: 2 as const,
      dialedIn: false,
    };
    const told = { guidedRecommendation, guidedAccepted: true };
    const untold = { guidedRecommendation: null, guidedAccepted: null };
    log(A);
    edit(A, { tasteBucket: 'both_sour_bitter', ...told });
    // The same taste sent again is no other taste.
    edit(A, { tasteBucket: 'both_sour_bitter' });
    edit(A, { rating: 2 });
    expect(brews.get(A)).toMatchObject(told);
    edit(A, { tasteBucket: 'sour' });
    expect(brews.get(A)).toMatchObject({ tasteBucket: 'sour', ...untold });
    edit(A, { tasteBucket: 'bitter', ...told });
    expect(brews.get(A)).toMatchObject(told);
    edit(A, { tasteBucket: null });
    expect(brews.get(A)).toMatchObject({ tasteBucket: null, ...untold });
  });
});

// Together they check every bag and brew after each of up to 5,000 writes. `expect` took most of the
// time, so the checks compare plainly.
it.each(seedParts(15, 10))(
  'keeps every gram through any writes, each sent once or twice (seed %d)',
  (seed) => {
    const random = seededRandom(seed);
    const { int, pick, chance } = random;
    for (let round = 0; round < 20; round++) {
      const { log, edit, freeze, thaw, beans, bags, portions, brews, entries, total } = bar();
      freeze(JAR, BAG, int(1, 2000) / 10);
      freeze(TIN, OTHER, int(1, 2500) / 10);
      for (let step = 0; step < 25; step++) {
        const at = `round ${round}, step ${step}`;
        const same = (what: string, id: string, found: unknown, wanted: unknown) => {
          if (!Object.is(found, wanted))
            expect.fail(`${at}: ${what} of ${id} is ${found}, not ${wanted}`);
        };
        const within = (what: string, id: string, found: number, min: number, max: number) => {
          if (!(found >= min && found <= max))
            expect.fail(`${at}: ${what} of ${id} is ${found}, not from ${min} to ${max}`);
        };
        const place = pick([
          {},
          { groundFrozen: false, freezeIntervalId: null },
          frozenFrom(null),
          { bagId: BAG, ...frozenFrom(JAR) },
          { bagId: OTHER, ...frozenFrom(TIN) },
          { bagId: pick([BAG, OTHER, UNOPENED]) },
        ]);
        const dose = { doseGrams: int(1, 900) / 10 };
        if (chance(0.1)) thaw(pick([JAR, TIN]));
        const id = pick(ids(6));
        if (!brews.has(id)) {
          log(id, { ...dose, bagId: BAG, ...place, servings: int(0, 4) / 4 });
        } else {
          const sent: UpdateBrew = {
            ...(chance(0.5) && dose),
            ...place,
            ...(chance(0.4) && { deleted: chance(0.5) }),
            ...(chance(0.3) && { rating: int(1, 5) }),
          };
          // A portion of the bag it is in by then, as both sides check.
          const { bagId } = { ...brews.get(id)!, ...sent };
          if (sent.freezeIntervalId && portions.get(sent.freezeIntervalId)!.bagId !== bagId)
            continue;
          if (Object.keys(sent).length === 0) continue;
          const { servings } = entries.get(id)!;
          edit(id, sent);
          const after = structuredClone({ bags, portions, brews, entries });
          edit(id, sent);
          expect({ bags, portions, brews, entries }, `${at}: ${id} sent twice`).toEqual(after);
          same('servings', id, entries.get(id)!.servings, servings);
        }
        for (const each of [BAG, OTHER, UNOPENED]) {
          same('total', each, total(each), 250);
          const [counter, frozen, status] = beans(each) as [number, number, BagStatus];
          within('counter', each, counter, 0, Number.POSITIVE_INFINITY);
          within('freezer', each, frozen, 0, Number.POSITIVE_INFINITY);
          const held = [...portions.values()].filter((p) => p.bagId === each);
          same('status', each, status, bagAfter(bags.get(each)!, held).status);
        }
        for (const [each, brew] of brews) {
          const entry = entries.get(each)!;
          same('entry caffeineMg', each, entry.caffeineMg, brew.snapshotEstimatedCaffeineMg);
          same('entry consumedAt', each, entry.consumedAt, brew.brewedAt);
          same('entry deletedAt', each, entry.deletedAt, brew.deletedAt);
          if (brew.deletedAt) same('deductedGrams', each, brew.deductedGrams, 0);
          within(
            'deductedGrams',
            each,
            brew.deductedGrams,
            Number.NEGATIVE_INFINITY,
            brew.doseGrams,
          );
        }
      }
    }
  },
);
