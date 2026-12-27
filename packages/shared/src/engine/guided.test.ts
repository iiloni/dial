import { describe, expect, it } from 'vitest';
import { type GuidedStep, guidedActionSchema, type TasteBucket, tasteBucketSchema } from '../lists';
import { seededRandom, seedParts } from '../testRandom';
import type { BurrEvent } from './burrs';
import {
  diagnose,
  type GuidedRecommendation,
  type GuidedShot,
  guidedRecommendationSchema,
  guidedText,
  manualGrind,
  needsAnswer,
  nextGuidedStep,
  type PreviousShot,
  previousShot,
  sessionBasket,
  withValue,
} from './guided';
import { type GrinderScale, snap } from './scale';
import type { ChainedBrew } from './session';

const tenths: GrinderScale = {
  scaleMin: 0,
  scaleMax: 10,
  scaleStep: 0.1,
  scaleDirection: 'lower_is_finer',
};
const clicks: GrinderScale = {
  scaleMin: 0,
  scaleMax: 40,
  scaleStep: 1,
  scaleDirection: 'higher_is_finer',
};

const nothing: GuidedRecommendation = {
  version: 1,
  action: 'keep',
  field: null,
  from: null,
  value: null,
  steps: null,
  nextStep: 4,
  dialedIn: false,
};
/** A recommendation that was followed, by what the rules read of it. */
const last = (
  action: GuidedRecommendation['action'],
  nextStep: GuidedStep,
  steps: number | null = null,
): GuidedRecommendation => {
  const field = action.startsWith('grind') ? 'grindSetting' : 'yieldGrams';
  const change = /^(grind|yield)/.test(action) ? { field, from: 1, value: 2 } : {};
  return guidedRecommendationSchema.parse({ ...nothing, ...change, action, nextStep, steps });
};

const previous = (
  guidedRecommendation: GuidedRecommendation | null,
  changes: Partial<PreviousShot> = {},
): PreviousShot => ({
  doseGrams: 18,
  yieldGrams: 36,
  brewTimeSeconds: 28,
  tasteBucket: 'sour',
  guidedAccepted: true,
  guidedRecommendation,
  ...changes,
});

const shot = (step: GuidedStep, changes: Partial<GuidedShot> = {}): GuidedShot => ({
  step,
  doseGrams: 18,
  yieldGrams: 36,
  brewTimeSeconds: 28,
  tasteBucket: 'sour',
  grindSetting: 4,
  grinder: tenths,
  basketGrams: 18,
  previous: null,
  ...changes,
});

describe('the worked examples', () => {
  type Expected = [
    action: GuidedRecommendation['action'],
    value: number | null,
    steps: number | null,
    nextStep: GuidedStep,
  ];
  const examples: [string, GuidedShot, Expected][] = [
    ['16 g dose', shot(1, { doseGrams: 16 }), ['dose', 18, null, 1]],
    ['18 s', shot(1, { brewTimeSeconds: 18 }), ['grind_finer', 3.7, 3, 2]],
    [
      '44 s, bitter',
      shot(2, { brewTimeSeconds: 44, tasteBucket: 'bitter' }),
      ['grind_coarser', 4.3, 3, 2],
    ],
    [
      '40 s, bitter, after 3 finer',
      shot(2, {
        brewTimeSeconds: 40,
        tasteBucket: 'bitter',
        previous: previous(last('grind_finer', 2, 3)),
      }),
      ['grind_coarser', 4.1, 1, 2],
    ],
    [
      '18 s, after 1 finer',
      shot(2, { brewTimeSeconds: 18, previous: previous(last('grind_finer', 2, 1)) }),
      ['grind_finer', 3.9, 1, 2],
    ],
    [
      '23 s, after 1 coarser',
      shot(2, { brewTimeSeconds: 23, previous: previous(last('grind_coarser', 2, 1)) }),
      ['yield_up', 41, null, 3],
    ],
    ['27 g in 21 s', shot(2, { yieldGrams: 27, brewTimeSeconds: 21 }), ['yield_up', 36, null, 2]],
    ['as given', shot(2), ['yield_up', 41, null, 3]],
    ['bitter', shot(2, { tasteBucket: 'bitter' }), ['yield_down', 31, null, 3]],
    [
      '41 g in 31 s, after more yield',
      shot(3, { yieldGrams: 41, brewTimeSeconds: 31, previous: previous(last('yield_up', 3)) }),
      ['yield_up', 46, null, 3],
    ],
    [
      '41 g in 31 s, bitter, after more yield',
      shot(3, {
        yieldGrams: 41,
        brewTimeSeconds: 31,
        tasteBucket: 'bitter',
        previous: previous(last('yield_up', 3)),
      }),
      ['grind_coarser', 4.1, 1, 4],
    ],
    [
      '54 g in 42 s, the 1:3 limit',
      shot(3, { yieldGrams: 54, brewTimeSeconds: 42 }),
      ['grind_finer', 3.9, 1, 4],
    ],
    ['watery', shot(4, { tasteBucket: 'watery' }), ['grind_finer', 3.9, 1, 4]],
    [
      'bitter, after 1 finer',
      shot(4, { tasteBucket: 'bitter', previous: previous(last('grind_finer', 4, 1)) }),
      ['between', null, null, 4],
    ],
    [
      'bitter, after between',
      shot(4, {
        tasteBucket: 'bitter',
        previous: previous(last('between', 4), { tasteBucket: 'bitter' }),
      }),
      ['between', null, null, 4],
    ],
    [
      '44 s, bitter, after between at 44 s',
      shot(4, {
        brewTimeSeconds: 44,
        tasteBucket: 'bitter',
        previous: previous(last('between', 4), { brewTimeSeconds: 44, tasteBucket: 'bitter' }),
      }),
      ['between', null, null, 4],
    ],
    [
      '40.3 s, bitter, after between at 39.8 s',
      shot(4, {
        brewTimeSeconds: 40.3,
        tasteBucket: 'bitter',
        previous: previous(last('between', 4), { brewTimeSeconds: 39.8, tasteBucket: 'bitter' }),
      }),
      ['between', null, null, 4],
    ],
    [
      '44 s, bitter, after between at 28 s',
      shot(4, {
        brewTimeSeconds: 44,
        tasteBucket: 'bitter',
        previous: previous(last('between', 4), { tasteBucket: 'bitter' }),
      }),
      ['grind_coarser', 4.3, 3, 2],
    ],
    [
      '15 s, after keep',
      shot(4, { brewTimeSeconds: 15, previous: previous(last('keep', 4)) }),
      ['grind_finer', 3.7, 3, 2],
    ],
    ['grind 0', shot(4, { grindSetting: 0 }), ['limit_finer', null, null, 4]],
    [
      'both sour and bitter',
      shot(3, { tasteBucket: 'both_sour_bitter' }),
      ['puck_prep', null, null, 3],
    ],
    [
      'balanced, 22 s',
      shot(2, { brewTimeSeconds: 22, tasteBucket: 'balanced' }),
      ['keep', null, null, 4],
    ],
    ['no time', shot(2, { brewTimeSeconds: null }), ['measure', null, null, 2]],
    [
      '18 s, grind 20 of 40 clicks',
      shot(2, { brewTimeSeconds: 18, grindSetting: 20, grinder: clicks }),
      ['grind_finer', 22, 2, 2],
    ],
  ];

  it.each(examples)('%s', (_, input, [action, value, steps, nextStep]) => {
    const result = diagnose(input);
    expect(result).toMatchObject({ action, value, steps, nextStep, dialedIn: action === 'keep' });
    expect(guidedRecommendationSchema.parse(result)).toEqual(result);
    const from = result.field && input[result.field];
    expect(result.from).toBe(from);
  });
});

describe('diagnose', () => {
  it('accepts a dose within half a gram, both ends included', () => {
    for (const doseGrams of [17.5, 18.5]) {
      expect(diagnose(shot(1, { doseGrams })).action).not.toBe('dose');
    }
    for (const doseGrams of [17.4, 18.6]) {
      expect(diagnose(shot(1, { doseGrams }))).toMatchObject({ action: 'dose', from: doseGrams });
    }
  });

  it('includes both ends of the window of 25 to 35 s, and scales the time to a 1:2 shot', () => {
    const action = (changes: Partial<GuidedShot>) => diagnose(shot(2, changes)).action;
    expect(action({ brewTimeSeconds: 25 })).toBe('yield_up');
    expect(action({ brewTimeSeconds: 24.9 })).toBe('grind_finer');
    expect(action({ brewTimeSeconds: 35 })).toBe('yield_up');
    expect(action({ brewTimeSeconds: 35.1 })).toBe('grind_coarser');
    expect(action({ brewTimeSeconds: 24, yieldGrams: 34 })).toBe('yield_up');
  });

  it('brings the yield to 1:2 before it goes by taste', () => {
    const bitter = { tasteBucket: 'bitter' } as const;
    const long = diagnose(shot(2, { ...bitter, yieldGrams: 41, brewTimeSeconds: 32 }));
    expect(long).toMatchObject({ action: 'yield_down', value: 36, nextStep: 2 });
    // A dose so small that whole grams can't come closer.
    const tiny = { doseGrams: 0.4, yieldGrams: 1, brewTimeSeconds: 35 };
    expect(diagnose(shot(2, { ...bitter, ...tiny })).nextStep).toBe(4);
  });

  it('asks for the missing weight or time only where it needs it', () => {
    expect(diagnose(shot(3, { yieldGrams: null }))).toMatchObject({
      action: 'measure',
      nextStep: 3,
    });
    expect(diagnose(shot(3, { brewTimeSeconds: null })).action).toBe('yield_up');
    expect(diagnose(shot(4, { yieldGrams: null })).action).toBe('grind_finer');
    expect(diagnose(shot(2, { yieldGrams: 0 })).action).toBe('measure');
  });

  it('keeps the yield between 1:1.3 and 1:3', () => {
    const yields = (yieldGrams: number, tasteBucket: TasteBucket) =>
      diagnose(shot(3, { yieldGrams, brewTimeSeconds: (yieldGrams * 28) / 36, tasteBucket }));
    expect(yields(52, 'syrupy')).toMatchObject({ action: 'yield_up', value: 54 });
    expect(yields(26, 'watery')).toMatchObject({ action: 'yield_down', value: 23 });
    expect(yields(23, 'watery')).toMatchObject({ action: 'grind_finer', nextStep: 4 });
    expect(yields(70, 'bitter')).toMatchObject({ action: 'yield_down', value: 54 });
  });

  it('forgets a recommendation that was not followed, or that the user replaced', () => {
    const following = (changes: Partial<PreviousShot>, action = last('grind_finer', 4, 1)) =>
      diagnose(shot(4, { tasteBucket: 'bitter', previous: previous(action, changes) })).action;
    expect(following({})).toBe('between');
    expect(following({ guidedAccepted: false })).toBe('grind_coarser');
    expect(following({ guidedAccepted: null })).toBe('grind_coarser');
    const manual = manualGrind({ guidedStep: 4, guidedRecommendation: null, grindSetting: 4 }, 3.9);
    expect(following({}, manual)).toBe('grind_coarser');
  });

  it('goes back to step 2 only for a flow that has moved', () => {
    const slow = { brewTimeSeconds: 44, tasteBucket: 'bitter' } as const;
    const stay = last('between', 4);
    expect(diagnose(shot(4, { ...slow, previous: previous(stay) })).nextStep).toBe(2);
    expect(diagnose(shot(4, { ...slow, previous: previous(stay, slow) })).action).toBe('between');
    // Shots of one recipe vary. Only a clear move counts.
    const edge = previous(stay, { brewTimeSeconds: 39.8, tasteBucket: 'bitter' });
    expect(diagnose(shot(4, { ...slow, brewTimeSeconds: 40.3, previous: edge })).nextStep).toBe(4);
    expect(diagnose(shot(4, { ...slow, brewTimeSeconds: 46, previous: edge })).nextStep).toBe(2);
    // Too slow then and too fast now is a change.
    const fast = shot(4, { brewTimeSeconds: 15, previous: previous(stay, slow) });
    expect(diagnose(fast)).toMatchObject({ action: 'grind_finer', nextStep: 2 });
    // After a change of the recipe the flow is meant to move.
    expect(
      diagnose(shot(4, { ...slow, previous: previous(last('grind_finer', 4, 1)) })).action,
    ).toBe('between');
    expect(diagnose(shot(3, { ...slow, previous: null })).nextStep).toBe(2);
  });

  it('stays between two settings while the taste asks for the one it came from', () => {
    const stay = previous(last('between', 4), { tasteBucket: 'bitter' });
    expect(diagnose(shot(4, { tasteBucket: 'syrupy', previous: stay })).action).toBe('between');
    expect(diagnose(shot(4, { tasteBucket: 'sour', previous: stay })).action).toBe('grind_finer');
  });

  it('says which way to turn without a grinder or a setting, and remembers how far', () => {
    const fast = { brewTimeSeconds: 18, grindSetting: null };
    const unset = { field: null, from: null, value: null };
    expect(diagnose(shot(2, fast))).toMatchObject({ ...unset, action: 'grind_finer', steps: 3 });
    const loose = shot(2, { ...fast, grinder: null });
    const first = diagnose(loose);
    expect(first).toMatchObject({ ...unset, action: 'grind_finer', steps: null });
    const slow = { ...loose, brewTimeSeconds: 40, tasteBucket: 'bitter' as const };
    const back = diagnose({ ...slow, previous: previous(first) });
    expect(back).toMatchObject({ ...unset, action: 'grind_coarser', steps: 1 });
    expect(diagnose({ ...loose, previous: previous(back) }).nextStep).toBe(3);
  });

  it('stops at the end of the scale, whichever way it runs', () => {
    const slow = { brewTimeSeconds: 44 };
    const at = (grindSetting: number, grinder: GrinderScale, changes: Partial<GuidedShot>) =>
      diagnose(shot(2, { grindSetting, grinder, ...changes }));
    expect(at(40, clicks, { brewTimeSeconds: 18 }).action).toBe('limit_finer');
    expect(at(0, clicks, slow).action).toBe('limit_coarser');
    expect(at(1, clicks, slow)).toMatchObject({ action: 'grind_coarser', value: 0, steps: 2 });
    // A setting from before the scale was corrected.
    expect(at(12, tenths, slow).action).toBe('limit_coarser');
  });
});

/** Coffee whose time and taste follow from the recipe by a fixed rule, on some grinder. */
function simulatedCoffee(random: ReturnType<typeof seededRandom>) {
  const range = random.pick([4, 10, 30, 40]);
  const scaleMin = random.pick([0, 1]);
  const grinder: GrinderScale = {
    scaleMin,
    scaleMax: scaleMin + range,
    scaleStep: random.pick([0.1, 0.25, 0.4, 0.5, 1, 2, 5].filter((step) => step < range)),
    scaleDirection: random.pick(['lower_is_finer', 'higher_is_finer']),
  };
  const sensitivity = 1 + random.next() * 8;
  const best = random.next() * 1.2 - 0.1;
  const lean = random.next() * 3 - 1.5;
  const tolerance = random.chance(0.3) ? 0 : random.next() * 0.3;
  const always = random.chance(0.2) ? random.pick(['sour', 'bitter', 'watery', 'syrupy']) : null;

  const pull = (doseGrams: number, yieldGrams: number, grindSetting: number, aged = 0) => {
    const place = (grindSetting - scaleMin) / range;
    const fineness = grinder.scaleDirection === 'lower_is_finer' ? 1 - place : place;
    const flow = 29 * Math.exp(sensitivity * (fineness - best) - aged);
    const ratio = yieldGrams / doseGrams;
    const extraction = Math.log(flow / 29) + ratio - 2 + lean;
    let tasteBucket: TasteBucket = 'balanced';
    if (always) tasteBucket = tasteBucketSchema.parse(always);
    else if (extraction < -tolerance) tasteBucket = ratio > 2.4 ? 'watery' : 'sour';
    else if (extraction > tolerance) tasteBucket = ratio < 1.7 ? 'syrupy' : 'bitter';
    const brewTimeSeconds = Math.max(1, Math.round(((flow * ratio) / 2) * 10) / 10);
    return { doseGrams, yieldGrams, brewTimeSeconds, grindSetting, tasteBucket };
  };
  return {
    grinder,
    pull,
    first: [
      16 + random.int(0, 40) / 10,
      random.int(20, 60),
      snap(scaleMin + random.next() * range, grinder),
    ] as const,
  };
}

type SimulatedBrew = PreviousShot & ChainedBrew & { grinderId: string };

/** Pulls shots and does as it is told until nothing is left to change. */
function dialIn(
  { grinder, pull, first }: ReturnType<typeof simulatedCoffee>,
  spoil: (shot: ReturnType<typeof pull>) => ReturnType<typeof pull> = (pulled) => pulled,
) {
  let recipe = { doseGrams: first[0], yieldGrams: first[1], grindSetting: first[2] };
  const brews: SimulatedBrew[] = [];
  let pulls = 0;
  let step: GuidedStep = 1;
  const next = (aged = 0) => {
    const pulled = spoil(pull(recipe.doseGrams, recipe.yieldGrams, recipe.grindSetting, aged));
    const chained = {
      id: String(pulls),
      previousBrewId: brews.at(-1)?.id ?? null,
      brewedAt: pulls,
      deletedAt: null,
      grinderId: 'g',
    };
    const previous = previousShot(chained, brews, []);
    const result = diagnose({ ...pulled, step, grinder, basketGrams: 18, previous });
    expect(guidedRecommendationSchema.safeParse(result).success).toBe(true);
    const { field, from, value } = result;
    if (field !== null && value !== null) {
      expect(from).toBe(pulled[field]);
      expect(value).not.toBe(from);
      if (field === 'grindSetting') {
        expect(value).toBe(snap(value, grinder));
        const up =
          (result.action === 'grind_finer') === (grinder.scaleDirection !== 'lower_is_finer');
        expect(value > pulled.grindSetting).toBe(up);
      }
      // One thing at a time: only that field of the recipe changes.
      recipe = { ...recipe, [field]: value };
    }
    pulls += 1;
    brews.push({ ...chained, ...pulled, guidedRecommendation: result, guidedAccepted: true });
    // Only the latest can matter, and looking through hundreds for each shot is slow.
    if (brews.length > 40) brews.shift();
    step = nextGuidedStep({ guidedStep: step, guidedRecommendation: result, guidedAccepted: true });
    return result;
  };
  return { next, recipe: () => recipe };
}

const ENDS = ['keep', 'between', 'limit_finer', 'limit_coarser'];
/** More than it takes to walk the longest scale here, of 400 settings, there by 3 and back by 1. */
const MOST_SHOTS = 600;

/** In each test below. Together those of one kind simulate 800 or 1,000. */
const RUNS = 100;

describe('dialing in with simulated shots', () => {
  it.each(seedParts(13, 10))(
    'ends, and then suggests nothing new while the coffee stays the same (seed %d)',
    (seed) => {
      const random = seededRandom(seed);
      const ended = new Set<string>();
      for (let run = 0; run < RUNS; run += 1) {
        const session = dialIn(simulatedCoffee(random));
        let result = session.next();
        let shots = 1;
        while (!ENDS.includes(result.action) && shots < MOST_SHOTS) {
          result = session.next();
          shots += 1;
        }
        expect(ENDS).toContain(result.action);
        ended.add(result.action);
        for (let more = 0; more < 10; more += 1) expect(session.next().action).toBe(result.action);
      }
      // Of every part, so of all together.
      expect([...ended].sort()).toEqual([...ENDS].sort());
    },
  );

  it.each(seedParts(14, 10))(
    'ends too when some shots channel or are not timed, and times vary (seed %d)',
    (seed) => {
      const random = seededRandom(seed);
      for (let run = 0; run < RUNS; run += 1) {
        const session = dialIn(simulatedCoffee(random), (pulled) => ({
          ...pulled,
          brewTimeSeconds: random.chance(0.05)
            ? 0
            : pulled.brewTimeSeconds * (0.95 + random.next() * 0.1),
          tasteBucket: random.chance(0.1) ? 'both_sour_bitter' : pulled.tasteBucket,
        }));
        let shots = 0;
        let action: string;
        do {
          action = session.next().action;
          shots += 1;
        } while (!ENDS.includes(action) && shots < 2 * MOST_SHOTS);
        expect(ENDS).toContain(action);
      }
    },
  );

  it.each(seedParts(16, 8))(
    'stays settled when the times of one recipe vary a little (seed %d)',
    (seed) => {
      const random = seededRandom(seed);
      let settled = 0;
      for (let run = 0; run < RUNS; run += 1) {
        const session = dialIn(simulatedCoffee(random), (pulled) => ({
          ...pulled,
          brewTimeSeconds: pulled.brewTimeSeconds * (0.97 + random.next() * 0.06),
        }));
        let result = session.next();
        for (let shots = 0; shots < MOST_SHOTS && !ENDS.includes(result.action); shots += 1) {
          result = session.next();
        }
        const { action, nextStep } = result;
        expect(ENDS).toContain(action);
        // At step 2 a flow that comes into the window goes on to step 3, as it should.
        if (action === 'keep' || nextStep !== 4) continue;
        for (let more = 0; more < 20; more += 1) expect(session.next().action).toBe(action);
        settled += 1;
      }
      expect(settled).toBeGreaterThan(6);
    },
  );

  it.each(seedParts(15, 10))(
    'starts again with the coarse grind once a dialed-in bag has aged (seed %d)',
    (seed) => {
      const random = seededRandom(seed);
      let aged = 0;
      for (let run = 0; run < RUNS; run += 1) {
        const coffee = simulatedCoffee(random);
        const session = dialIn(coffee);
        let result = session.next();
        for (let shots = 0; shots < MOST_SHOTS && !ENDS.includes(result.action); shots += 1) {
          result = session.next();
        }
        if (result.action !== 'keep') continue;
        const { doseGrams, yieldGrams, grindSetting } = session.recipe();
        const flow = (age: number) => {
          const { brewTimeSeconds } = coffee.pull(doseGrams, yieldGrams, grindSetting, age);
          return (brewTimeSeconds * 2 * doseGrams) / yieldGrams;
        };
        const now = coffee.pull(doseGrams, yieldGrams, grindSetting, 1);
        if (now.tasteBucket === 'balanced' || flow(1) >= 20) continue;
        expect(session.next(1)).toMatchObject({ nextStep: 2 });
        aged += 1;
      }
      expect(aged).toBeGreaterThan(5);
    },
  );
});

describe('the recommendation', () => {
  it('has one field at most, and only the one its action changes', () => {
    const move = diagnose(shot(2, { brewTimeSeconds: 18 }));
    const accepts = (changes: object) =>
      guidedRecommendationSchema.safeParse({ ...move, ...changes }).success;
    expect(accepts({})).toBe(true);
    expect(accepts({ field: 'yieldGrams' })).toBe(false);
    expect(accepts({ field: null })).toBe(false);
    expect(accepts({ value: null })).toBe(false);
    expect(accepts({ action: 'keep' })).toBe(false);
    const none = { field: null, from: null, value: null };
    expect(accepts(none)).toBe(true);
    for (const action of ['dose', 'yield_up', 'yield_down', 'manual']) {
      expect(accepts({ ...none, action })).toBe(false);
    }
    expect(accepts({ version: 2 })).toBe(false);
    expect(accepts({ text: 'Grind finer' })).toBe(false);
  });

  it('is manual when the user sets the next grind, and keeps the step', () => {
    const replaced = diagnose(shot(2));
    const by = (guidedStep: GuidedStep | null, guidedRecommendation: GuidedRecommendation | null) =>
      manualGrind({ guidedStep, guidedRecommendation, grindSetting: null }, 4.2);
    expect(by(2, replaced)).toMatchObject({ action: 'manual', value: 4.2, nextStep: 3 });
    expect(by(2, null).nextStep).toBe(2);
    expect(by(null, null).nextStep).toBeNull();
    expect(guidedRecommendationSchema.safeParse(by(null, null)).success).toBe(true);
  });

  it('needs an answer only when it changes something', () => {
    const answered = guidedActionSchema.options.filter((action) => needsAnswer({ action }));
    expect(answered).toEqual([
      'dose',
      'grind_finer',
      'grind_coarser',
      'yield_up',
      'yield_down',
      'manual',
    ]);
  });
});

it('gives the next brew its step', () => {
  const guidedRecommendation = diagnose(shot(2));
  const next = (guidedAccepted: boolean | null) =>
    nextGuidedStep({ guidedStep: 2, guidedRecommendation, guidedAccepted });
  expect(nextGuidedStep(null)).toBe(1);
  expect(next(true)).toBe(3);
  expect(next(null)).toBe(3);
  expect(next(false)).toBe(2);
  const untasted = { guidedRecommendation: null, guidedAccepted: null };
  expect(nextGuidedStep({ guidedStep: 3, ...untasted })).toBe(3);
  expect(nextGuidedStep({ guidedStep: null, ...untasted })).toBe(1);
});

describe('previousShot', () => {
  const chain = (...actions: (GuidedRecommendation['action'] | null)[]) =>
    actions.map((action, i) => ({
      ...previous(action && last(action, 4)),
      id: String(i),
      previousBrewId: i === 0 ? null : String(i - 1),
      brewedAt: i * 1000,
      deletedAt: null,
      grinderId: 'g',
    }));
  const swap = (occurredAt: number, grinderId = 'g'): BurrEvent => ({
    grinderId,
    eventType: 'swap_burrs',
    occurredAt,
    zeroOffsetDelta: null,
  });
  const leadsTo = (
    brews: ReturnType<typeof chain>,
    events: BurrEvent[] = [],
    grinderId: string | null = 'g',
  ) => {
    const brew = { previousBrewId: brews.at(-1)?.id ?? null, brewedAt: 1e6, grinderId };
    return previousShot(brew, brews, events)?.id;
  };

  it('passes over shots that say nothing about the recipe', () => {
    expect(leadsTo(chain('grind_finer', 'puck_prep', 'measure', null))).toBe('0');
    expect(leadsTo(chain('grind_finer', 'yield_up'))).toBe('1');
    expect(leadsTo(chain(null, 'measure'))).toBeUndefined();
    expect(leadsTo([])).toBeUndefined();
  });

  it('is the first of those a grinder was settled at, so slow ageing is seen', () => {
    expect(leadsTo(chain('between', 'grind_finer', 'between', null, 'between'))).toBe('2');
    expect(leadsTo(chain('limit_finer', 'between'))).toBe('1');
    expect(leadsTo(chain('keep', 'keep'))).toBe('1');
  });

  it('is none from another grinder or other burrs', () => {
    const brews = chain('grind_finer', 'between', 'between');
    expect(leadsTo(brews, [], 'other')).toBeUndefined();
    expect(leadsTo(brews, [], null)).toBeUndefined();
    expect(leadsTo(brews, [swap(5000)])).toBeUndefined();
    expect(leadsTo(brews, [swap(1500)])).toBe('2');
    expect(leadsTo(brews, [swap(5000, 'other')])).toBe('1');
  });
});

describe('withValue', () => {
  const finer = diagnose(shot(2, { brewTimeSeconds: 18 }));

  it('counts the steps the user chose, by which the next shot is judged', () => {
    const wide = withValue(diagnose(shot(4)), 3.5, tenths);
    expect(wide).toMatchObject({ action: 'grind_finer', from: 4, value: 3.5, steps: 5 });
    expect(guidedRecommendationSchema.parse(wide)).toEqual(wide);
    expect(withValue(finer, 3.9, tenths)).toMatchObject({ value: 3.9, steps: 1 });
    const slow = shot(2, { brewTimeSeconds: 45, tasteBucket: 'bitter', grindSetting: 3.5 });
    const next = diagnose({ ...slow, previous: previous({ ...wide, nextStep: 2 }) });
    expect(next).toMatchObject({ action: 'grind_coarser', value: 3.6, steps: 1 });
  });

  it('is a grind of their own when it is turned the other way or not at all', () => {
    for (const value of [4, 4.2]) {
      const own = withValue(finer, value, tenths);
      expect(own).toMatchObject({ action: 'manual', value, steps: null, nextStep: 2 });
      expect(guidedRecommendationSchema.safeParse(own).success).toBe(true);
    }
  });

  it('follows a yield either way, and forgets one that was put back', () => {
    const up = diagnose(shot(3));
    expect(withValue(up, 44, tenths)).toMatchObject({ action: 'yield_up', value: 44 });
    expect(withValue(up, 30, tenths)).toMatchObject({ action: 'yield_down', value: 30 });
    const same = previous(withValue(up, 36, tenths));
    expect(diagnose(shot(3, { tasteBucket: 'bitter', previous: same })).action).toBe('yield_down');
    expect(withValue(diagnose(shot(1, { doseGrams: 16 })), 17, tenths).value).toBe(17);
  });
});

it("keeps to the brewer's basket, else to the first dose of the session", () => {
  const session = [{ doseGrams: 17 }, { doseGrams: 19 }];
  expect(sessionBasket({ defaultBasketGrams: 18 }, session)).toBe(18);
  expect(sessionBasket({ defaultBasketGrams: null }, session)).toBe(17);
  expect(sessionBasket({ defaultBasketGrams: null }, [])).toBeNull();
});

describe('guidedText', () => {
  const text = (changes: Partial<GuidedRecommendation>) => guidedText({ ...nothing, ...changes });

  it.each([
    ['dose', 1, 18, 'Use 18 g of coffee'],
    ['grind_finer', 2, 3.7, 'Grind finer: 3.7'],
    ['grind_coarser', 2, 4.3, 'Grind coarser: 4.3'],
    ['yield_up', 2, 36, 'Let it run to 36 g in the cup'],
    ['yield_down', 2, 36, 'Stop at 36 g in the cup'],
    ['yield_up', 3, 41, 'Let it run to 41 g in the cup'],
    ['yield_down', 3, 31, 'Stop at 31 g in the cup'],
    ['grind_finer', 4, 3.9, 'Grind a touch finer: 3.9'],
    ['grind_coarser', 4, 4.1, 'Grind a touch coarser: 4.1'],
    ['grind_finer', 2, null, 'Grind finer'],
    ['grind_coarser', 4, null, 'Grind a touch coarser'],
    ['manual', 2, 4.2, 'Next grind: 4.2'],
  ] as const)('puts %s at step %d in words', (action, nextStep, value, headline) => {
    expect(text({ action, nextStep, value }).headline).toBe(headline);
  });

  it('gives a different reason at step 2 than by taste', () => {
    for (const action of ['grind_finer', 'grind_coarser', 'yield_up', 'yield_down'] as const) {
      const later = action.startsWith('yield') ? 3 : 4;
      expect(text({ action, nextStep: 2 }).why).not.toBe(text({ action, nextStep: later }).why);
    }
  });

  it('is one short action and one sentence for every action', () => {
    for (const action of guidedActionSchema.options) {
      for (const nextStep of [1, 2, 3, 4] as const) {
        const { headline, why } = text({ action, nextStep, value: 4 });
        expect(headline).toMatch(/[^.]$/);
        expect(why).toMatch(/^[A-Z][^.]*\.$/);
      }
    }
  });

  it('writes numbers as the caller does', () => {
    const { headline } = guidedText(diagnose(shot(2, { brewTimeSeconds: 18 })), (value) =>
      value.toFixed(2).replace('.', ','),
    );
    expect(headline).toBe('Grind finer: 3,70');
  });
});
