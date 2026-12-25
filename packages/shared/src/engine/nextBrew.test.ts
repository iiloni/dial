import { describe, expect, it } from 'vitest';
import type { BrewLog } from '../brews';
import type { Grinder } from '../grinders';
import type { BurrEvent } from './burrs';
import { brewHistory, type HistoryBag } from './history';
import { type BrewingBrewer, nextBrew } from './nextBrew';

const AT = '2026-12-20T12:00:00.000Z';
/** Of a day in December. */
const on = (day: number) => `2026-12-${String(day).padStart(2, '0')}T08:00:00.000Z`;

const grinder = (id: string, values: Partial<Grinder> = {}) =>
  ({
    id,
    isDefault: false,
    archivedAt: null,
    createdAt: on(1),
    defaultSlowFed: false,
    scaleMin: 0,
    scaleMax: 10,
    scaleStep: 0.1,
    scaleDirection: 'lower_is_finer',
    ...values,
  }) as Grinder;

const machine: BrewingBrewer = {
  id: 'machine',
  archetype: 'espresso',
  defaultBasketGrams: 18,
  defaultWaterTempC: 93,
  defaultTargetRatio: 2,
};
const v60: BrewingBrewer = {
  id: 'v60',
  archetype: 'pour_over',
  defaultBasketGrams: null,
  defaultWaterTempC: null,
  defaultTargetRatio: null,
};

const bag = (id: string, values: Partial<HistoryBag> = {}): HistoryBag => ({
  id,
  coffeeId: 'kenya',
  roastDate: '2026-12-01',
  status: 'active',
  coffee: { roaster: 'Harbor', roastLevel: 'light', process: 'washed' },
  portions: [],
  ...values,
});
const portion = (id: string, day: number, weightGrams = 100, thawedAt: string | null = null) => ({
  id,
  frozenAt: on(day),
  thawedAt,
  thawShare: null,
  weightGrams,
});

const shot = (id: string, values: Partial<BrewLog> = {}) =>
  ({
    id,
    brewedAt: on(15),
    bagId: 'bag',
    coffeeId: 'kenya',
    grinderId: 'g',
    brewerId: 'machine',
    archetype: 'espresso',
    previousBrewId: null,
    groundFrozen: false,
    freezeIntervalId: null,
    temperatureMode: 'hot',
    drinkStyle: 'straight_espresso',
    drinkStyleCustom: null,
    doseGrams: 18,
    grindSetting: 4.3,
    slowFed: false,
    waterTempC: 93,
    yieldGrams: 36,
    waterWeightGrams: null,
    iceWeightGrams: null,
    dilutionWaterGrams: null,
    preInfusionSeconds: 5,
    brewTimeSeconds: 29,
    steepTimeSeconds: null,
    pressureNote: null,
    extractionParams: null,
    tasteBucket: 'balanced',
    rating: 4,
    notes: 'Sweet',
    guidedStep: 'grind',
    guidedRecommendation: null,
    guidedAccepted: null,
    deletedAt: null,
    ...values,
  }) as BrewLog;

/** An accepted change of one field. */
const accepted = (field: 'grindSetting' | 'yieldGrams' | 'doseGrams', value: number) =>
  ({
    guidedRecommendation: { field, value },
    guidedAccepted: true,
  }) as Partial<BrewLog>;

const zeroMoved = (day: number, zeroOffsetDelta: number): BurrEvent => ({
  grinderId: 'g',
  eventType: 'adjust_zero',
  occurredAt: on(day),
  zeroOffsetDelta,
});
const swapped = (day: number): BurrEvent => ({
  grinderId: 'g',
  eventType: 'swap_burrs',
  occurredAt: on(day),
  zeroOffsetDelta: null,
});

type Given = {
  brews?: BrewLog[];
  bag?: HistoryBag;
  others?: HistoryBag[];
  grinders?: Grinder[];
  events?: BurrEvent[];
  brewer?: BrewingBrewer;
  from?: string;
};
function next({ brews = [], events = [], others = [], brewer = machine, from, ...given }: Given) {
  const own = given.bag ?? bag('bag');
  const grinders = given.grinders ?? [grinder('g', { isDefault: true })];
  const history = brewHistory({ brews, bags: [own, ...others], grinders, events, zone: 'UTC' });
  return nextBrew({ bag: own, brewer, history, at: AT, from });
}

describe('the worked examples', () => {
  const other = bag('other');
  const examples: {
    name: string;
    given: Given;
    source: number;
    grind: number | null;
    also?: object;
    burrsSwapped?: boolean;
    recommended?: string;
  }[] = [
    { name: 'the same again', given: { brews: [shot('1')] }, source: 1, grind: 4.3 },
    {
      name: 'the zero moved by +0.5 since',
      given: { brews: [shot('1')], events: [zeroMoved(16, 0.5)] },
      source: 1,
      grind: 4.8,
    },
    {
      name: 'the burrs swapped since',
      given: { brews: [shot('1')], events: [swapped(16)] },
      source: 1,
      grind: 4.3,
      burrsSwapped: true,
    },
    {
      name: 'an accepted grind of 4.1, and the zero moved by +0.5 since',
      given: {
        brews: [shot('1', accepted('grindSetting', 4.1))],
        events: [zeroMoved(16, 0.5)],
      },
      source: 1,
      grind: 4.6,
      recommended: 'grindSetting',
    },
    {
      name: 'an accepted yield of 40 g, and the burrs swapped since',
      given: { brews: [shot('1', accepted('yieldGrams', 40))], events: [swapped(16)] },
      source: 1,
      grind: 4.3,
      also: { yieldGrams: 40 },
      burrsSwapped: true,
      recommended: 'yieldGrams',
    },
    {
      name: 'another bag of the coffee',
      given: { brews: [shot('1', { bagId: 'other' })], others: [other] },
      source: 2,
      grind: 4.3,
      also: { previousBrewId: null },
    },
    {
      name: 'another coffee, with nothing in common to predict from',
      given: {
        brews: [shot('1', { bagId: 'other', coffeeId: 'brazil' })],
        others: [
          bag('other', {
            coffeeId: 'brazil',
            coffee: { roaster: 'Quay', roastLevel: 'dark', process: 'natural' },
          }),
        ],
      },
      source: 3,
      grind: null,
    },
    {
      name: 'no brew with this brewer',
      given: { brewer: v60 },
      source: 4,
      grind: null,
      also: { doseGrams: 15, waterWeightGrams: 240, yieldGrams: null, waterTempC: 94 },
    },
  ];
  it.each(examples)('$name', ({ given, source, grind, also, burrsSwapped, recommended }) => {
    expect(next(given)).toMatchObject({
      source,
      burrsSwapped: burrsSwapped ?? false,
      recommended: recommended ?? null,
      values: { doseGrams: 18, yieldGrams: 36, grindSetting: grind, ...also },
    });
  });
});

describe('what it starts from', () => {
  it('is the latest of the bag and brewer, by its id when two were at once', () => {
    const brews = [
      shot('1', { brewedAt: on(14) }),
      shot('3'),
      shot('2'),
      shot('4', { brewedAt: on(16), deletedAt: on(17) }),
      shot('5', { brewedAt: on(18), bagId: 'other' }),
    ];
    const { clonedFrom, values } = next({ brews, others: [bag('other')] });
    expect([clonedFrom?.id, values.previousBrewId]).toEqual(['3', '3']);
  });

  it('is the same coffee before a later brew of another', () => {
    const brews = [
      shot('1', { bagId: 'other', doseGrams: 17 }),
      shot('2', { brewedAt: on(18), bagId: 'third', coffeeId: 'brazil', doseGrams: 20 }),
    ];
    const others = [bag('other'), bag('third', { coffeeId: 'brazil' })];
    expect(next({ brews, others })).toMatchObject({ source: 2, values: { doseGrams: 17 } });
  });

  it('is the brew to make again, whatever came after it', () => {
    const brews = [shot('1', { doseGrams: 17 }), shot('2', { brewedAt: on(18) })];
    expect(next({ brews, from: '1' })).toMatchObject({
      source: 1,
      values: { doseGrams: 17, previousBrewId: '1' },
    });
    // Of a bag that is finished, with another picked in its place.
    const ofOther = [shot('1', { doseGrams: 17, bagId: 'other' }), shot('2')];
    expect(next({ brews: ofOther, others: [bag('other')], from: '1' })).toMatchObject({
      source: 2,
      values: { doseGrams: 17, bagId: 'bag', previousBrewId: null },
    });
  });

  it('is not a brew to make again that is gone, or was made with another brewer', () => {
    const brews = [shot('1', { deletedAt: on(16) }), shot('2'), shot('3', { brewerId: 'v60' })];
    for (const from of ['1', '3', 'unknown'])
      expect(next({ brews, from }).clonedFrom?.id).toBe('2');
  });
});

describe('what goes along', () => {
  it('is the recipe, without what is measured or said each time', () => {
    const { values } = next({
      brews: [shot('1', { slowFed: true, pressureNote: '6 bar', iceWeightGrams: 80 })],
    });
    expect(values).toMatchObject({
      slowFed: true,
      pressureNote: '6 bar',
      iceWeightGrams: 80,
      preInfusionSeconds: null,
      brewTimeSeconds: null,
      tasteBucket: null,
      rating: null,
      notes: null,
      guidedRecommendation: null,
      guidedAccepted: null,
    });
  });

  it('has a guided step for an espresso alone', () => {
    expect(next({ brews: [shot('1')] }).values.guidedStep).not.toBeNull();
    expect(next({ brewer: v60 }).values.guidedStep).toBeNull();
  });

  it('is not a change that was declined, or belonged to another bag', () => {
    const declined = shot('1', { ...accepted('yieldGrams', 40), guidedAccepted: false });
    expect(next({ brews: [declined] })).toMatchObject({
      recommended: null,
      values: { yieldGrams: 36 },
    });
    const elsewhere = shot('1', { ...accepted('yieldGrams', 40), bagId: 'other' });
    expect(next({ brews: [elsewhere], others: [bag('other')] })).toMatchObject({
      recommended: null,
      values: { yieldGrams: 36 },
    });
  });

  it('starts a new brewer from its own recipe', () => {
    expect(next({}).values).toMatchObject({
      doseGrams: 18,
      yieldGrams: 36,
      waterWeightGrams: null,
      waterTempC: 93,
      grinderId: 'g',
      previousBrewId: null,
    });
  });
});

describe('the grinder', () => {
  const fresh = grinder('new', { isDefault: true, defaultSlowFed: true });

  it('is replaced by the default one when it is archived, with a grind of that one', () => {
    const brews = [
      shot('1', accepted('grindSetting', 4.1)),
      shot('2', { brewedAt: on(14), grinderId: 'new', grindSetting: 7 }),
    ];
    const old = grinder('g', { archivedAt: on(16) });
    expect(next({ brews, grinders: [old, fresh] })).toMatchObject({
      source: 1,
      recommended: null,
      prediction: { recommendedGrind: 7, sampleCount: 1 },
      // How it was fed is part of the recipe, also in another grinder.
      values: { grinderId: 'new', grindSetting: 7, slowFed: false, previousBrewId: '1' },
    });
    expect(next({ brews: [shot('1')], grinders: [old] }).values).toMatchObject({
      grinderId: null,
      grindSetting: null,
    });
  });

  it('feeds as it is used to when there is nothing to go by', () => {
    expect(next({ grinders: [fresh] }).values).toMatchObject({ grinderId: 'new', slowFed: true });
  });

  it('stays out of coffee that was bought ground', () => {
    const ground = shot('1', { grinderId: null, grindSetting: null });
    expect(next({ brews: [ground] }).values).toMatchObject({ grinderId: null, grindSetting: null });
  });
});

describe('from frozen', () => {
  const fromFrozen = shot('1', { groundFrozen: true, freezeIntervalId: 'p1' });
  const taken = (portions: HistoryBag['portions'], values: Partial<HistoryBag> = {}) => {
    const { groundFrozen, freezeIntervalId } = next({
      brews: [fromFrozen],
      bag: bag('bag', { portions, ...values }),
    }).values;
    return [groundFrozen, freezeIntervalId];
  };

  it('goes on with the portion that was frozen first', () => {
    expect(taken([portion('p2', 5), portion('p1', 4)])).toEqual([true, 'p1']);
    expect(taken([portion('p2', 5), portion('p1', 4, 0)])).toEqual([true, 'p2']);
  });

  it('goes back to the counter when no portion is left', () => {
    expect(taken([portion('p1', 4, 0), portion('p2', 5, 100, on(10))])).toEqual([false, null]);
  });

  it('is what a bag that is all in the freezer has, whatever came before', () => {
    const frozen = bag('bag', { status: 'frozen', portions: [portion('p1', 4)] });
    for (const brews of [[], [shot('1')]])
      expect(next({ brews, bag: frozen }).values).toMatchObject({
        groundFrozen: true,
        freezeIntervalId: 'p1',
      });
  });

  it('is not where a portion is thawing or the last brew used the counter', () => {
    const own = bag('bag', { portions: [portion('p1', 4)] });
    expect(next({ brews: [shot('1')], bag: own }).values.groundFrozen).toBe(false);
  });
});
