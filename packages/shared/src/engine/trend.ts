import type { TasteBucket } from '../lists';
import { TREND_LEAST_BREWS, TREND_LEAST_ERRORS } from './defaults';
import { fix6, roundTo } from './rounding';
import { type GrinderScale, type GrindWay, turnBetween } from './scale';

/** A line needs this many points, over at least this many days. */
const LEAST_POINTS = 3;
const LEAST_SPAN_DAYS = 5;

export type TrendPoint = { age: number; grind: number; weight: number };

export type TrendFit = {
  youngest: number;
  oldest: number;
  /** How much the grind changes in a day. */
  slope: number;
  grindAt: (age: number) => number;
};

/** The weighted least-squares line of grind against age, or null with too little to draw one. */
export function fitTrend(points: readonly TrendPoint[]): TrendFit | null {
  if (points.length < LEAST_POINTS) return null;
  const ages = points.map(({ age }) => age);
  const youngest = Math.min(...ages);
  const oldest = Math.max(...ages);
  if (fix6(oldest - youngest) < LEAST_SPAN_DAYS) return null;

  const mean = (value: (point: TrendPoint) => number) =>
    points.reduce((sum, point) => sum + point.weight * value(point), 0) /
    points.reduce((sum, point) => sum + point.weight, 0);
  const meanAge = mean(({ age }) => age);
  const meanGrind = mean(({ grind }) => grind);
  const slope =
    mean(({ age, grind }) => (age - meanAge) * (grind - meanGrind)) /
    mean(({ age }) => (age - meanAge) ** 2);
  return { youngest, oldest, slope, grindAt: (age) => meanGrind + slope * (age - meanAge) };
}

export type TrendBrew = {
  /** Effective age, or null for a brew of an undated bag. */
  age: number | null;
  /** The adjusted reading. */
  grind: number;
  baseline: number;
  slowFed: boolean;
  tasteBucket: TasteBucket | null;
  groundFrozen: boolean;
};

export type TrendLine = {
  baseline: number;
  slowFed: boolean;
  from: { age: number; grind: number };
  to: { age: number; grind: number };
  /** How many brews it was drawn through. */
  brews: number;
  /** The grind's change in a day, and the standard error of that. */
  slope: number;
  slopeError: number;
};

/** The lines of a drift chart, for the brews on show ("Trend line"). */
export function trendLines(brews: readonly TrendBrew[]): TrendLine[] {
  const groups = new Map<string, { baseline: number; slowFed: boolean; points: TrendPoint[] }>();
  for (const { age, grind, baseline, slowFed, tasteBucket, groundFrozen } of brews) {
    if (age === null || groundFrozen || tasteBucket !== 'balanced') continue;
    const key = `${baseline} ${slowFed}`;
    const group = groups.get(key) ?? { baseline, slowFed, points: [] };
    group.points.push({ age, grind, weight: 1 });
    groups.set(key, group);
  }
  return [...groups.values()]
    .sort((a, b) => a.baseline - b.baseline || Number(a.slowFed) - Number(b.slowFed))
    .flatMap(({ baseline, slowFed, points }) => {
      const fit = fitTrend(points);
      if (!fit) return [];
      const end = (age: number) => ({ age, grind: fit.grindAt(age) });
      return [
        {
          baseline,
          slowFed,
          from: end(fit.youngest),
          to: end(fit.oldest),
          brews: points.length,
          slope: fit.slope,
          slopeError: slopeError(points, fit),
        },
      ];
    });
}

/** The standard error of an unweighted line's slope: how far off it could be, given the scatter. */
function slopeError(points: readonly TrendPoint[], { grindAt }: TrendFit) {
  const sum = (value: (point: TrendPoint) => number) =>
    points.reduce((total, point) => total + value(point), 0);
  const meanAge = sum(({ age }) => age) / points.length;
  const scatter = sum(({ age, grind }) => (grind - grindAt(age)) ** 2) / (points.length - 2);
  return Math.sqrt(scatter / sum(({ age }) => (age - meanAge) ** 2));
}

/** A grind that moves by `amount` one way every so many days, or with `way` null, that stays. */
export type Drift = { way: GrindWay; amount: number; days: number } | { way: null };

/** What a trend line can be said to show, or null for too little to say ("Drift in words"). */
export function driftOf(
  { from, to, brews, slope, slopeError }: TrendLine,
  grinder: GrinderScale,
): Drift | null {
  if (brews < TREND_LEAST_BREWS) return null;
  const { scaleStep } = grinder;
  const span = to.age - from.age;
  const margin = TREND_LEAST_ERRORS * slopeError;
  if (fix6((Math.abs(slope) + margin) * span) < scaleStep) return { way: null };
  if (fix6(Math.abs(slope) - margin) <= 0 || fix6(Math.abs(slope) * span) < scaleStep) return null;

  const turn = turnBetween(from.grind, to.grind, grinder);
  if (!turn) return null;
  // The fewest steps whose days come out whole, or near enough for "about".
  const stepDays = scaleStep / Math.abs(slope);
  let steps = Math.max(1, roundTo(1 / stepDays, 0));
  while (!isNearWhole(steps * stepDays)) steps += 1;
  return {
    way: turn.way,
    amount: roundTo(steps * scaleStep, 2),
    days: roundTo(steps * stepDays, 0),
  };
}

const isNearWhole = (days: number) =>
  roundTo(days, 0) >= 1 && fix6(Math.abs(days - roundTo(days, 0)) / days) <= 0.15;
