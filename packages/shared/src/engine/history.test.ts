import { expect, it } from 'vitest';
import type { BrewLog } from '../brews';
import type { Grinder } from '../grinders';
import { effectiveAge } from './age';
import { brewHistory, type HistoryBag } from './history';
import { predictGrind } from './predictor';

const grinder = {
  id: 'g',
  scaleMin: 0,
  scaleMax: 10,
  scaleStep: 0.01,
  scaleDirection: 'lower_is_finer',
} as Grinder;
const coffee = { roaster: 'Harbor', roastLevel: 'light', process: 'washed' } as const;
const bag = (id: string, coffeeId: string, roastDate: string): HistoryBag => ({
  id,
  coffeeId,
  roastDate,
  status: 'active',
  coffee,
  portions: [],
});
const brew = (id: string, bagId: string, day: number, values: Partial<BrewLog> = {}) =>
  ({
    id,
    bagId,
    coffeeId: 'kenya',
    brewerId: 'machine',
    grinderId: 'g',
    archetype: 'espresso',
    brewedAt: `2026-12-${String(day).padStart(2, '0')}T08:00:00.000Z`,
    grindSetting: 4,
    slowFed: false,
    groundFrozen: false,
    freezeIntervalId: null,
    tasteBucket: 'balanced',
    deletedAt: null,
    ...values,
  }) as BrewLog;

const bags = [bag('a', 'kenya', '2026-12-01'), bag('b', 'kenya', '2026-12-05')];
const at = '2026-12-20T12:00:00.000Z';
const history = (brews: BrewLog[]) =>
  brewHistory({ brews, bags, grinders: [grinder], events: [], zone: 'UTC' });

it('has the latest first, of every kind of question, without deleted ones', () => {
  const made = history([
    brew('1', 'a', 10),
    brew('2', 'b', 12, { brewerId: 'v60' }),
    brew('4', 'a', 14),
    brew('3', 'a', 14),
    brew('5', 'a', 15, { deletedAt: at }),
  ]);
  const ids = (brews: readonly BrewLog[]) => brews.map(({ id }) => id);
  expect(ids(made.brews)).toEqual(['4', '3', '2', '1']);
  expect(ids(made.ofBag('a'))).toEqual(['4', '3', '1']);
  expect(ids(made.ofBrewer('v60'))).toEqual(['2']);
  expect(ids(made.ofBag('unknown'))).toEqual([]);
  expect(made.brew('5')).toBeUndefined();
});

it('predicts as the predictor does, with each brew aged as its own bag', () => {
  const brews = [
    brew('1', 'a', 9, { grindSetting: 4.6 }),
    brew('2', 'a', 13, { grindSetting: 4.4 }),
    brew('3', 'b', 19, { grindSetting: 4.1, tasteBucket: 'sour' }),
  ];
  const target = { ...coffee, coffeeId: 'kenya', archetype: 'espresso', slowFed: false } as const;
  const ageAt = (day: string, instant: string) =>
    effectiveAge({ roastDate: day, portions: [], at: instant, zone: 'UTC', lot: 'counter' });
  const expected = predictGrind({
    target: { ...target, age: ageAt('2026-12-05', at) },
    grinder,
    events: [],
    brews: brews.map((each) => ({
      ...each,
      ...coffee,
      age: ageAt(each.bagId === 'a' ? '2026-12-01' : '2026-12-05', each.brewedAt),
    })),
  });
  const made = history(brews);
  const ask = () =>
    made.startingGrind({
      bag: bags[1] as HistoryBag,
      archetype: 'espresso',
      grinderId: 'g',
      slowFed: false,
      lot: 'counter',
      at,
    });
  expect(ask()).toEqual(expected);
  expect(ask()).toEqual(expected);
  expect(expected?.sampleCount).toBe(3);
});

it('waits for the bag of a brew, and has nothing to say without a grinder', () => {
  const made = history([brew('1', 'not here yet', 10)]);
  const asked = { bag: bags[0] as HistoryBag, archetype: 'espresso', slowFed: false } as const;
  expect(made.startingGrind({ ...asked, grinderId: 'g', lot: 'counter', at })).toBeNull();
  expect(made.startingGrind({ ...asked, grinderId: null, lot: 'counter', at })).toBeNull();
});
