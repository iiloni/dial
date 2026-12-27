import { describe, expect, it } from 'vitest';
import { roundTo } from './engine/rounding';
import type { BagStatus } from './lists';
import { seededRandom } from './testRandom';
import {
  bagAfter,
  bagStatus,
  bagWithout,
  freezeFromCounter,
  frozenWeight,
  movePortion,
  moveWeight,
  splitPortion,
  takeWeight,
} from './weights';

type Portion = {
  id: string;
  thawedAt: string | null;
  weightGrams: number;
  thawShare: number | null;
};
type Bag = {
  remainingWeightGrams: number;
  openedDate: string | null;
  finishedAt: string | null;
  status: BagStatus;
};

const THAWED = '2026-12-01T08:00:00.000Z';
const bagOf = (remainingWeightGrams: number, changes: Partial<Bag> = {}): Bag => ({
  remainingWeightGrams,
  openedDate: '2026-11-01',
  finishedAt: null,
  status: 'active',
  ...changes,
});
const open = (id: string, weightGrams: number): Portion => ({
  id,
  thawedAt: null,
  weightGrams,
  thawShare: null,
});

/** A bag and its portions, written to as the server does it. */
function cellar(counter: number) {
  let bag = bagOf(counter);
  let portions: Portion[] = [];
  const find = (id: string) => portions.find((portion) => portion.id === id)!;
  const put = (id: string, changes: Partial<Portion>) => {
    portions = portions.map((portion) =>
      portion.id === id ? { ...portion, ...changes } : portion,
    );
  };
  const keep = (changes: Partial<Bag>) => {
    bag = { ...bag, ...changes };
  };
  return {
    state: () => ({ bag, portions }),
    total: () => Number((bag.remainingWeightGrams + frozenWeight(portions)).toFixed(6)),
    adjust: (remainingWeightGrams: number) =>
      keep(bagAfter({ ...bag, remainingWeightGrams }, portions)),
    freeze(id: string, wanted?: number) {
      const frozen = freezeFromCounter(bag, portions, wanted);
      if (!frozen) return;
      portions = [...portions, { ...open(id, 0), ...frozen.portion }];
      keep(frozen.bag);
    },
    move(id: string, to: 'counter' | 'freezer') {
      const moved = movePortion(bag, portions, find(id), to);
      put(id, { ...moved.portion, thawedAt: to === 'counter' ? THAWED : null });
      keep(moved.bag);
    },
    split(id: string, from: string, wanted: number) {
      const split = splitPortion(bag, portions, find(from), wanted);
      if (!split) return;
      put(from, split.from);
      portions = [...portions, { id, thawedAt: THAWED, ...split.portion }];
      keep(split.bag);
    },
    remove(id: string) {
      keep(bagWithout(bag, portions, find(id)));
      portions = portions.filter((portion) => portion.id !== id);
    },
    /** What a brew does, which gives back what it took. */
    brew(dose: number, from?: string) {
      const source = from === undefined ? undefined : find(from);
      const held = source?.thawedAt === null ? source.weightGrams : bag.remainingWeightGrams;
      const taken = takeWeight(held, dose);
      const move = (gone: number) => {
        // Beans of a portion that was thawed since go back on the counter.
        if (from === undefined || find(from).thawedAt !== null)
          return keep(bagAfter(bag, portions, { counter: -gone }));
        keep(bagAfter(bag, portions, { frozen: -gone }));
        put(from, { weightGrams: roundTo(find(from).weightGrams - gone, 1) });
      };
      move(taken);
      return { taken, undo: () => move(-taken) };
    },
  };
}

it.each([
  ['once an earlier 18 g is given back', 250, 232, 211.5, 229.5],
  ['once an earlier 18 g is taken too', 232, 250, 229.5, 211.5],
  ['where more was given', 200, 150, 170, 220],
  ['down to an empty bag', 5, 20, 2, 0],
  ['without a rounding error', 0.3, 0.2, 0.1, 0.2],
])('does the same to another balance %s', (_, held, before, after, left) => {
  expect(moveWeight(held, before, after)).toBe(left);
});

describe('the status of a bag', () => {
  it.each([
    ['finished', { finishedAt: THAWED }, 0, 50],
    ['finished', { finishedAt: THAWED, openedDate: null }, 250, 0],
    ['frozen', {}, 0, 50],
    ['frozen', { openedDate: null }, 0, 0.1],
    ['active', {}, 10, 50],
    // An empty counter does not finish a bag.
    ['active', {}, 0, 0],
    ['resting', { openedDate: null }, 250, 0],
    ['resting', { openedDate: null }, 100, 150],
    ['resting', { openedDate: null }, 0, 0],
  ] as const)(
    'is %s with %j, %d g on the counter and %d g frozen',
    (status, changes, counter, frozen) => {
      expect(bagStatus(bagOf(counter, changes), frozen)).toBe(status);
    },
  );

  it('counts only what is still in the freezer', () => {
    const portions = [open('a', 0.1), open('b', 0.2), { ...open('c', 70), thawedAt: THAWED }];
    expect(frozenWeight(portions)).toBe(0.3);
    expect(frozenWeight([])).toBe(0);
  });
});

describe('moving weight', () => {
  // The worked example of docs/data-model.md, "What each write does".
  it('follows the worked example', () => {
    const bag = cellar(250);
    const now = () => {
      const { bag: row, portions } = bag.state();
      return [row.remainingWeightGrams, frozenWeight(portions), row.status];
    };
    bag.brew(18);
    expect(now()).toEqual([232, 0, 'active']);
    bag.freeze('p', 100);
    expect(now()).toEqual([132, 100, 'active']);
    bag.brew(18, 'p').undo();
    const b = bag.brew(20, 'p');
    expect(now()).toEqual([132, 80, 'active']);
    bag.split('q', 'p', 30);
    expect(now()).toEqual([162, 50, 'active']);
    expect(bag.state().portions[1]).toMatchObject({ weightGrams: 30, thawShare: 0.1852 });
    bag.adjust(10);
    const c = bag.brew(18);
    expect(c.taken).toBe(10);
    expect(now()).toEqual([0, 50, 'frozen']);
    c.undo();
    b.undo();
    expect(now()).toEqual([10, 70, 'active']);
    bag.move('p', 'counter');
    expect(now()).toEqual([80, 0, 'active']);
    expect(bag.state().portions[0]).toMatchObject({ weightGrams: 70, thawShare: 0.875 });
    bag.brew(20, 'p');
    expect(now()).toEqual([60, 0, 'active']);
  });

  it('freezes no more than the counter holds, and nothing from an empty one', () => {
    expect(freezeFromCounter(bagOf(100), [], 30)).toEqual({
      bag: { remainingWeightGrams: 70, status: 'active' },
      portion: { weightGrams: 30 },
    });
    for (const wanted of [undefined, 100, 400])
      expect(freezeFromCounter(bagOf(100), [], wanted)).toEqual({
        bag: { remainingWeightGrams: 0, status: 'frozen' },
        portion: { weightGrams: 100 },
      });
    expect(freezeFromCounter(bagOf(0), [open('a', 50)])).toBeNull();
  });

  it('thaws and refreezes a whole bag', () => {
    const portion = open('a', 100);
    const thawed = movePortion(bagOf(0), [portion], portion, 'counter');
    expect(thawed).toEqual({
      bag: { remainingWeightGrams: 100, status: 'active' },
      portion: { weightGrams: 100, thawShare: 1 },
    });
    const after = { ...portion, ...thawed.portion, thawedAt: THAWED };
    expect(movePortion(bagOf(100), [after], after, 'freezer')).toEqual({
      bag: { remainingWeightGrams: 0, status: 'frozen' },
      portion: { weightGrams: 100, thawShare: null },
    });
  });

  it('puts back only what the counter still has', () => {
    const portion = { ...open('a', 70), thawedAt: THAWED, thawShare: 0.5 };
    expect(movePortion(bagOf(50), [portion], portion, 'freezer')).toEqual({
      bag: { remainingWeightGrams: 0, status: 'frozen' },
      portion: { weightGrams: 50, thawShare: null },
    });
  });

  it('gives an empty portion the whole of an empty counter, and none of another', () => {
    const portion = open('a', 0);
    const share = (counter: number) =>
      movePortion(bagOf(counter), [portion], portion, 'counter').portion.thawShare;
    expect(share(0)).toBe(1);
    expect(share(20)).toBe(0);
  });

  it('splits off no more than a portion holds, and nothing once it is empty or thawed', () => {
    const portion = open('a', 40);
    expect(splitPortion(bagOf(60), [portion], portion, 100)).toEqual({
      bag: { remainingWeightGrams: 100, status: 'active' },
      from: { weightGrams: 0 },
      portion: { weightGrams: 40, thawShare: 0.4 },
    });
    for (const spent of [open('a', 0), { ...portion, thawedAt: THAWED }])
      expect(splitPortion(bagOf(60), [spent], spent, 10)).toBeNull();
  });

  it('gives back an open portion that is removed, and nothing for a thawed one', () => {
    const portion = open('a', 40);
    expect(bagWithout(bagOf(0), [portion], portion).remainingWeightGrams).toBe(40);
    const thawed = { ...portion, thawedAt: THAWED };
    expect(bagWithout(bagOf(40), [thawed], thawed).remainingWeightGrams).toBe(40);
  });

  it('keeps the total through any freezes and thaws, however often they repeat', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const random = seededRandom(seed);
      const start = random.int(0, 5000) / 10;
      const bag = cellar(start);
      for (let step = 0; step < 30; step++) {
        const { portions } = bag.state();
        const some = random.int(1, 1500) / 10;
        const any = portions.length ? random.pick(portions).id : null;
        const action = random.int(0, 4);
        if (any === null || action === 0)
          bag.freeze(`p${step}`, random.chance(0.3) ? undefined : some);
        else if (action === 1) bag.split(`p${step}`, any, some);
        else if (action === 4) bag.remove(any);
        else {
          const to = action === 2 ? 'counter' : 'freezer';
          bag.move(any, to);
          const once = bag.state();
          bag.move(any, to);
          expect(bag.state()).toEqual(once);
        }
        expect(bag.total(), `seed ${seed}, step ${step}`).toBe(start);
        const { bag: row, portions: after } = bag.state();
        const weights = [row.remainingWeightGrams, ...after.map(({ weightGrams }) => weightGrams)];
        expect(Math.min(...weights)).toBeGreaterThanOrEqual(0);
        expect(row.status).toBe(bagStatus(row, frozenWeight(after)));
      }
    }
  });
});
