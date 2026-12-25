import type { Archetype, Process, RoastLevel, TasteBucket } from '../lists';
import { type BurrEvent, baselineAt, currentBaseline, stitch } from './burrs';
import type { Instant } from './days';
import { TASTE_WEIGHTS } from './defaults';
import { type GrinderScale, snap } from './scale';
import { fitTrend } from './trend';

/** The width of the bell curve of ages, in days. */
const SIGMA_DAYS = 5;
const LEAST_NEARNESS = 0.01;
/** How far past its youngest and oldest sample a line is read. */
const REACH_DAYS = 5;

export type PredictorCoffee = {
  coffeeId: string;
  roaster: string | null;
  roastLevel: RoastLevel | null;
  process: Process | null;
};

export type PredictorTarget = PredictorCoffee & {
  archetype: Archetype;
  /** Effective age of the lot about to be ground, or null. */
  age: number | null;
  slowFed: boolean;
};

/** A brew with its coffee's fields and its effective age, both as its bag is now. */
export type PredictorBrew = PredictorCoffee & {
  grinderId: string | null;
  archetype: Archetype;
  brewedAt: Instant;
  grindSetting: number | null;
  slowFed: boolean;
  groundFrozen: boolean;
  tasteBucket: TasteBucket | null;
  deletedAt: Instant | null;
  age: number | null;
};

export type GrindPrediction = {
  recommendedGrind: number;
  tier: 1 | 2 | 3;
  sampleCount: number;
  /** False when only brews with the other feeding style were found. */
  feedingMatched: boolean;
  method: 'fit' | 'mean';
  basisLabel: string;
};

type Sample = PredictorBrew & { grind: number };
type Tier = { tier: 1 | 2 | 3; samples: Sample[]; label: string };

/** A roaster's name as it is compared, or null for a name with nothing in it. */
function roasterKey(name: string | null) {
  const plain = (name ?? '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  return plain.trim().replace(/\s+/g, ' ') || null;
}

/** Two coffees of the process `other` need have nothing in common, so it counts as not known. */
const knownProcess = (process: Process | null) => (process === 'other' ? null : process);

const words = (value: RoastLevel | Process) => value.replaceAll('_', '-');

function firstTier(samples: Sample[], target: PredictorTarget): Tier | null {
  const sameCoffee = samples.filter(({ coffeeId }) => coffeeId === target.coffeeId);
  if (sameCoffee.length > 0) return { tier: 1, samples: sameCoffee, label: 'Same coffee' };

  const { roastLevel } = target;
  if (roastLevel === null) return null;
  const roast = `${words(roastLevel)} roast`;
  const sameRoast = samples.filter((sample) => sample.roastLevel === roastLevel);
  const process = knownProcess(target.process);
  const ofProcess = (from: Sample[]) =>
    process === null ? [] : from.filter((sample) => sample.process === process);

  const roaster = roasterKey(target.roaster);
  if (roaster !== null) {
    const sameRoaster = sameRoast.filter((sample) => roasterKey(sample.roaster) === roaster);
    const label = `Same roaster, ${roast}`;
    const narrowed = ofProcess(sameRoaster);
    if (process !== null && narrowed.length > 0) {
      return { tier: 2, samples: narrowed, label: `${label}, ${words(process)}` };
    }
    if (sameRoaster.length > 0) return { tier: 2, samples: sameRoaster, label };
  }

  const sameProcess = ofProcess(sameRoast);
  if (process === null || sameProcess.length === 0) return null;
  const label = `${roast[0]?.toUpperCase()}${roast.slice(1)}, ${words(process)} coffees`;
  return { tier: 3, samples: sameProcess, label };
}

function nearness(age: number | null, targetAge: number | null) {
  const apart = age === null || targetAge === null ? SIGMA_DAYS : age - targetAge;
  return Math.max(LEAST_NEARNESS, Math.exp(-(apart ** 2) / (2 * SIGMA_DAYS ** 2)));
}

function tasteWeight(taste: TasteBucket | null) {
  if (taste === null) return TASTE_WEIGHTS.untasted;
  return taste === 'balanced' ? TASTE_WEIGHTS.balanced : TASTE_WEIGHTS.other;
}

/** The grind of a tier read off its trend at the target's age, or null when it has none. */
function fitted({ tier, samples }: Tier, targetAge: number | null) {
  if (tier !== 1 || targetAge === null) return null;
  const points = samples.flatMap(({ age, grind, tasteBucket }) =>
    age === null || tasteBucket !== 'balanced'
      ? []
      : [{ age, grind, weight: nearness(age, targetAge) }],
  );
  const fit = fitTrend(points);
  if (!fit) return null;
  const { youngest, oldest, grindAt } = fit;
  const readAt = Math.min(Math.max(targetAge, youngest - REACH_DAYS), oldest + REACH_DAYS);
  return { method: 'fit' as const, grind: grindAt(readAt), sampleCount: points.length };
}

function averaged({ samples }: Tier, targetAge: number | null) {
  let total = 0;
  let sum = 0;
  for (const { age, grind, tasteBucket } of samples) {
    const weight = tasteWeight(tasteBucket) * nearness(age, targetAge);
    total += weight;
    sum += weight * grind;
  }
  return { method: 'mean' as const, grind: sum / total, sampleCount: samples.length };
}

/** A grind to start from, or null with no history (docs/algorithms.md, "Starting-grind predictor"). */
export function predictGrind({
  target,
  grinder,
  events,
  brews,
}: {
  target: PredictorTarget;
  grinder: GrinderScale & { id: string };
  events: readonly BurrEvent[];
  brews: readonly PredictorBrew[];
}): GrindPrediction | null {
  const current = currentBaseline(grinder.id, events);
  const samples = brews.flatMap((brew): Sample[] => {
    const { grindSetting, brewedAt } = brew;
    if (
      brew.deletedAt !== null ||
      brew.groundFrozen ||
      grindSetting === null ||
      brew.grinderId !== grinder.id ||
      brew.archetype !== target.archetype ||
      baselineAt(grinder.id, brewedAt, events) !== current
    ) {
      return [];
    }
    const reading = { grinderId: grinder.id, brewedAt, grindSetting };
    return [{ ...brew, grind: stitch(reading, events).adjusted }];
  });

  for (const feedingMatched of [true, false]) {
    const slowFed = feedingMatched === target.slowFed;
    const found = firstTier(
      samples.filter((sample) => sample.slowFed === slowFed),
      target,
    );
    if (!found) continue;
    const { method, grind, sampleCount } = fitted(found, target.age) ?? averaged(found, target.age);
    const basis = [found.label, sampleCount === 1 ? '1 brew' : `${sampleCount} brews`];
    if (!feedingMatched) basis.push(slowFed ? 'slow-fed brews' : 'normal-fed brews');
    return {
      recommendedGrind: snap(grind, grinder),
      tier: found.tier,
      sampleCount,
      feedingMatched,
      method,
      basisLabel: basis.join(' · '),
    };
  }
  return null;
}
