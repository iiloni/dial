import { describe, expect, it } from 'vitest';
import { processSchema, roastLevelSchema, tasteBucketSchema } from '../lists';
import { seededRandom } from '../testRandom';
import type { BurrEvent } from './burrs';
import { type PredictorBrew, type PredictorTarget, predictGrind } from './predictor';
import type { GrinderScale } from './scale';

const grinder = {
  id: 'g',
  scaleMin: 0,
  scaleMax: 10,
  scaleStep: 0.1,
  scaleDirection: 'lower_is_finer' as const,
};
/** Settings a hundredth apart show the value before it is snapped to a tenth. */
const fine = { ...grinder, scaleStep: 0.01 };

const target = (changes: Partial<PredictorTarget> = {}): PredictorTarget => ({
  coffeeId: 'coffee',
  roaster: 'Café Río',
  roastLevel: 'light',
  process: 'washed',
  archetype: 'espresso',
  age: 12,
  slowFed: false,
  ...changes,
});
const brew = (changes: Partial<PredictorBrew> = {}): PredictorBrew => ({
  coffeeId: 'coffee',
  roaster: 'Café Río',
  roastLevel: 'light',
  process: 'washed',
  grinderId: 'g',
  archetype: 'espresso',
  brewedAt: '2026-12-01T12:00:00.000Z',
  grindSetting: 4,
  slowFed: false,
  groundFrozen: false,
  tasteBucket: 'balanced',
  deletedAt: null,
  age: 12,
  ...changes,
});
const at = (grindSetting: number, age: number | null, tasteBucket: PredictorBrew['tasteBucket']) =>
  brew({ grindSetting, age, tasteBucket });

const predict = (
  brews: PredictorBrew[],
  changes: Partial<PredictorTarget> = {},
  events: BurrEvent[] = [],
) => predictGrind({ target: target(changes), grinder, events, brews });

describe('the worked examples', () => {
  const balanced = [at(4.6, 8, 'balanced'), at(4.4, 12, 'balanced'), at(4.1, 18, 'balanced')];
  const examples = [
    {
      age: 12,
      brews: [at(4, 10, 'balanced'), at(4.4, 12, 'sour'), at(3.8, 20, null)],
      method: 'mean',
      count: 3,
      unsnapped: 4.04,
      result: 4,
    },
    {
      age: 15,
      brews: [...balanced, at(5.5, 9, 'sour')],
      method: 'fit',
      count: 3,
      unsnapped: 4.25,
      result: 4.3,
    },
    { age: 40, brews: balanced, method: 'fit', count: 3, unsnapped: 3.85, result: 3.9 },
    {
      age: null,
      brews: [at(4, null, 'balanced'), at(4.4, 12, 'bitter')],
      method: 'mean',
      count: 2,
      unsnapped: 4.07,
      result: 4.1,
    },
  ];
  it.each(examples)('at age $age: $method of $count is $result', (example) => {
    const { age, brews, method, count, unsnapped, result } = example;
    expect(predict(brews, { age })).toEqual({
      recommendedGrind: result,
      tier: 1,
      sampleCount: count,
      feedingMatched: true,
      method,
      basisLabel: `Same coffee · ${count} brews`,
    });
    const input = { target: target({ age }), grinder: fine, events: [], brews };
    expect(predictGrind(input)?.recommendedGrind).toBe(unsnapped);
  });
});

describe('samples', () => {
  it('gives nothing without any', () => {
    expect(predict([])).toBeNull();
    const unusable = [
      brew({ deletedAt: '2026-12-02T12:00:00.000Z' }),
      brew({ groundFrozen: true }),
      brew({ grindSetting: null }),
      brew({ grinderId: 'other' }),
      brew({ grinderId: null }),
      brew({ archetype: 'pour_over' }),
    ];
    expect(predict(unusable)).toBeNull();
    expect(predict([...unusable, brew()])).toMatchObject({ sampleCount: 1 });
  });

  it('uses only the current burrs, translated to their zero', () => {
    const event = (eventType: BurrEvent['eventType'], occurredAt: string, delta?: number) => ({
      grinderId: 'g',
      eventType,
      occurredAt,
      zeroOffsetDelta: delta ?? null,
    });
    const events = [
      event('swap_burrs', '2026-12-05T12:00:00.000Z'),
      event('adjust_zero', '2026-12-10T12:00:00.000Z', 1.5),
    ];
    const before = brew({ grindSetting: 8, brewedAt: '2026-12-04T12:00:00.000Z' });
    const after = brew({ grindSetting: 4, brewedAt: '2026-12-06T12:00:00.000Z' });
    expect(predict([before], {}, events)).toBeNull();
    expect(predict([before, after], {}, events)).toMatchObject({
      recommendedGrind: 5.5,
      sampleCount: 1,
      basisLabel: 'Same coffee · 1 brew',
    });
  });
});

describe('tiers', () => {
  const other = { coffeeId: 'other' };
  const elsewhere = { ...other, roaster: 'Somebody Else' };

  it('uses the first with a sample, alone', () => {
    const brews = [
      brew({ ...elsewhere, grindSetting: 7 }),
      brew({ ...other, grindSetting: 6 }),
      brew({ grindSetting: 5 }),
    ];
    expect(predict(brews)).toMatchObject({ tier: 1, recommendedGrind: 5 });
    expect(predict(brews.slice(0, 2))).toMatchObject({
      tier: 2,
      recommendedGrind: 6,
      basisLabel: 'Same roaster, light roast, washed · 1 brew',
    });
    expect(predict(brews.slice(0, 1))).toMatchObject({
      tier: 3,
      recommendedGrind: 7,
      basisLabel: 'Light roast, washed coffees · 1 brew',
    });
  });

  it('narrows a roaster to the process only when some share it', () => {
    const natural = brew({ ...other, process: 'natural', grindSetting: 6 });
    const washed = brew({ ...other, grindSetting: 5 });
    expect(predict([natural, washed])).toMatchObject({ recommendedGrind: 5, sampleCount: 1 });
    expect(predict([natural])).toMatchObject({
      tier: 2,
      recommendedGrind: 6,
      basisLabel: 'Same roaster, light roast · 1 brew',
    });
    expect(predict([natural, washed], { process: null })).toMatchObject({
      tier: 2,
      sampleCount: 2,
      basisLabel: 'Same roaster, light roast · 2 brews',
    });
  });

  it('counts the process other as missing', () => {
    const brews = [brew({ ...elsewhere, process: 'other' })];
    expect(predict(brews, { process: 'other' })).toBeNull();
    const sameRoaster = [brew({ ...other, process: 'other' }), brew(other)];
    expect(predict(sameRoaster, { process: 'other' })).toMatchObject({
      sampleCount: 2,
      basisLabel: 'Same roaster, light roast · 2 brews',
    });
  });

  it('skips a tier the target lacks a field for', () => {
    expect(predict([brew(other)], { roastLevel: null })).toBeNull();
    expect(predict([brew(other)], { roaster: null })).toMatchObject({ tier: 3 });
    expect(predict([brew({ ...other, roaster: null })], { roaster: ' ' })?.tier).toBe(3);
    expect(predict([brew(elsewhere)], { process: null })).toBeNull();
    expect(predict([brew({ ...other, roastLevel: null })])).toBeNull();
    expect(predict([brew()], { roaster: null, roastLevel: null, process: null })?.tier).toBe(1);
  });

  it('compares roasters without case, accents or extra spaces', () => {
    const brews = [brew({ ...other, roaster: '  Café  Río' })];
    expect(predict(brews, { roaster: 'cafe rio' })).toMatchObject({ tier: 2 });
    expect(predict(brews, { roaster: 'caferio' })).toMatchObject({ tier: 3 });
  });

  it('writes list values as words', () => {
    const coffee = { roastLevel: 'medium_light', process: 'wet_hulled' } as const;
    expect(predict([brew({ ...elsewhere, ...coffee })], coffee)?.basisLabel).toBe(
      'Medium-light roast, wet-hulled coffees · 1 brew',
    );
  });

  it('fits a line in tier 1 only', () => {
    const brews = [
      brew({ ...other, age: 8 }),
      brew({ ...other, age: 12 }),
      brew({ ...other, age: 18 }),
    ];
    expect(predict(brews)).toMatchObject({ tier: 2, method: 'mean' });
  });
});

describe('feeding', () => {
  it('prefers a lower tier with the same feeding to the same coffee with the other', () => {
    const brews = [
      brew({ slowFed: true, grindSetting: 3 }),
      brew({ coffeeId: 'other', roaster: null, grindSetting: 5 }),
    ];
    expect(predict(brews)).toMatchObject({ tier: 3, recommendedGrind: 5, feedingMatched: true });
  });

  it('says when only the other kind was found', () => {
    expect(predict([brew({ slowFed: true })])).toMatchObject({
      feedingMatched: false,
      basisLabel: 'Same coffee · 1 brew · slow-fed brews',
    });
    expect(predict([brew()], { slowFed: true })).toMatchObject({
      feedingMatched: false,
      basisLabel: 'Same coffee · 1 brew · normal-fed brews',
    });
  });
});

describe('random histories', () => {
  const random = seededRandom(56);
  const coffee = () => ({
    coffeeId: random.pick(['coffee', 'b', 'c']),
    roaster: random.pick(['Café Río', 'cafe rio', 'Else', null]),
    roastLevel: random.pick([null, ...roastLevelSchema.options.slice(0, 2)]),
    process: random.pick([null, ...processSchema.options.slice(0, 2)]),
  });
  const age = () => (random.chance(0.2) ? null : random.next() * 60);
  const cases = Array.from({ length: 2000 }, () => {
    const scale: GrinderScale = random.pick([
      { ...grinder, scaleMax: 40, scaleStep: 1, scaleDirection: 'higher_is_finer' },
      { ...grinder, scaleMin: 1, scaleStep: 0.4 },
      { ...grinder, scaleMin: 0.25, scaleMax: 3.1, scaleStep: 0.07 },
      grinder,
    ]);
    const events = Array.from(
      { length: random.int(0, 3) },
      (): BurrEvent => ({
        grinderId: 'g',
        eventType: random.chance(0.2) ? 'swap_burrs' : 'adjust_zero',
        occurredAt: random.int(0, 1000),
        zeroOffsetDelta: random.int(-300, 300) / 100,
      }),
    ).map((event) =>
      event.eventType === 'swap_burrs' ? { ...event, zeroOffsetDelta: null } : event,
    );
    const brews = Array.from({ length: random.int(0, 14) }, () =>
      brew({
        ...coffee(),
        brewedAt: random.int(0, 1000),
        // Also outside the scale: it can have been corrected since.
        grindSetting: random.int(-500, 4500) / 100,
        slowFed: random.chance(0.4),
        groundFrozen: random.chance(0.1),
        tasteBucket: random.pick([null, 'balanced', ...tasteBucketSchema.options]),
        age: age(),
      }),
    );
    const wanted = target({ ...coffee(), age: age(), slowFed: random.chance(0.5) });
    return { target: wanted, grinder: { ...scale, id: 'g' }, events, brews };
  });

  it('always gives a setting the grinder has', () => {
    let found = 0;
    for (const input of cases) {
      const { scaleMin, scaleMax, scaleStep } = input.grinder;
      const prediction = predictGrind(input);
      if (!prediction) continue;
      found += 1;
      const { recommendedGrind } = prediction;
      expect(recommendedGrind).toBeGreaterThanOrEqual(scaleMin);
      expect(recommendedGrind).toBeLessThanOrEqual(scaleMax);
      const steps = (recommendedGrind - scaleMin) / scaleStep;
      expect(steps).toBeCloseTo(Math.round(steps), 6);
    }
    expect(found).toBeGreaterThan(cases.length / 4);
  });

  it('never mixes feeding styles: removing the kind that was not used changes nothing', () => {
    let fallbacks = 0;
    for (const input of cases) {
      const prediction = predictGrind(input);
      if (!prediction) continue;
      if (!prediction.feedingMatched) fallbacks += 1;
      const used = prediction.feedingMatched === input.target.slowFed;
      const alone = input.brews.filter(({ slowFed }) => slowFed === used);
      expect(predictGrind({ ...input, brews: alone })).toEqual(prediction);
    }
    expect(fallbacks).toBeGreaterThan(0);
  });

  it('does not depend on the order of the brews', () => {
    for (const input of cases) {
      const reversed = { ...input, brews: input.brews.toReversed() };
      expect(predictGrind(reversed)).toEqual(predictGrind(input));
    }
  });
});
