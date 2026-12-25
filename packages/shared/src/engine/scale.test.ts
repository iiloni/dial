import { expect, it } from 'vitest';
import { type GrinderScale, snap } from './scale';

const scale = (scaleMin: number, scaleMax: number, scaleStep: number): GrinderScale => ({
  scaleMin,
  scaleMax,
  scaleStep,
  scaleDirection: 'lower_is_finer',
});

it.each([
  [4.35, scale(0, 10, 0.1), 4.4],
  [4.349, scale(0, 10, 0.1), 4.3],
  [12, scale(0, 10, 0.1), 10],
  [-1, scale(0, 10, 0.1), 0],
  [9.9, scale(1, 10, 0.4), 9.8],
])('snaps %d on %j to %d', (value, grinder, expected) => {
  expect(snap(value, grinder)).toBe(expected);
});
