import { describe, expect, it } from 'vitest';
import { fitTrend, type TrendBrew, trendLines } from './trend';

const point = (age: number, grind: number, weight = 1) => ({ age, grind, weight });
const brew = (age: number | null, grind: number, changes: Partial<TrendBrew> = {}): TrendBrew => ({
  age,
  grind,
  baseline: 0,
  slowFed: false,
  tasteBucket: 'balanced',
  groundFrozen: false,
  ...changes,
});
const example = [brew(8, 4.6), brew(12, 4.4), brew(18, 4.1)];

describe('fitTrend', () => {
  it('needs 3 points across 5 days', () => {
    expect(fitTrend([])).toBeNull();
    expect(fitTrend([point(8, 4), point(18, 4)])).toBeNull();
    expect(fitTrend([point(8, 4), point(9, 4), point(12.99, 4)])).toBeNull();
    expect(fitTrend([point(8, 4), point(9, 4), point(13, 4)])).not.toBeNull();
    // Five days, but for floating-point noise.
    expect(fitTrend([point(8, 4), point(9, 4), point(13 - 1e-12, 4)])).not.toBeNull();
  });

  it('weighs its points', () => {
    const points = [point(0, 0), point(10, 10), point(10, 0, 3)];
    expect(fitTrend(points)?.grindAt(10)).toBeCloseTo(2.5, 10);
  });
});

describe('trendLines', () => {
  it('draws from the youngest to the oldest brew and no further', () => {
    const [line, ...others] = trendLines(example);
    expect(others).toEqual([]);
    expect(line).toMatchObject({ baseline: 0, slowFed: false, from: { age: 8 }, to: { age: 18 } });
    expect(line?.from.grind).toBeCloseTo(4.6, 10);
    expect(line?.to.grind).toBeCloseTo(4.1, 10);
  });

  it('leaves out brews that are not balanced, have no age or were ground from frozen', () => {
    const extra = [
      brew(9, 9, { tasteBucket: 'sour' }),
      brew(9, 9, { tasteBucket: null }),
      brew(null, 9),
      brew(9, 9, { groundFrozen: true }),
    ];
    expect(trendLines([...extra, ...example])).toEqual(trendLines(example));
    expect(trendLines([...extra, ...example.slice(1)])).toEqual([]);
  });

  it('draws one for each baseline and feeding style, never across them', () => {
    const variants = [
      { baseline: 1, slowFed: true },
      { baseline: 0, slowFed: true },
      { baseline: 1, slowFed: false },
      { baseline: 0, slowFed: false },
    ];
    const all = variants.flatMap((variant, index) =>
      example.map((one) => ({ ...one, ...variant, grind: one.grind + index })),
    );
    const lines = trendLines(all);
    expect(lines.map(({ baseline, slowFed }) => [baseline, slowFed])).toEqual([
      [0, false],
      [0, true],
      [1, false],
      [1, true],
    ]);
    expect(lines.map(({ from }) => Math.round(from.grind * 10) / 10)).toEqual([7.6, 5.6, 6.6, 4.6]);
    // One of each is not three of anything.
    expect(trendLines(variants.map((variant, i) => brew(8 + 5 * i, 4, variant)))).toEqual([]);
  });
});
