import type { TasteBucket } from '../lists';
import { fix6 } from './rounding';

/** A line needs this many points, over at least this many days. */
const LEAST_POINTS = 3;
const LEAST_SPAN_DAYS = 5;

export type TrendPoint = { age: number; grind: number; weight: number };

export type TrendFit = {
  youngest: number;
  oldest: number;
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
  return { youngest, oldest, grindAt: (age) => meanGrind + slope * (age - meanAge) };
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
      return [{ baseline, slowFed, from: end(fit.youngest), to: end(fit.oldest) }];
    });
}
