import { expect, it } from 'vitest';
import { type GrinderScale, snap, turnBetween, turnGrind } from './scale';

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

it.each([
  [4, 'finer', 3, scale(0, 10, 0.1), 3.7],
  [4, 'coarser', 1, scale(0, 10, 0.1), 4.1],
  [0.2, 'finer', 3, scale(0, 10, 0.1), 0],
  [0, 'finer', 1, scale(0, 10, 0.1), null],
  [9.8, 'coarser', 1, scale(1, 10, 0.4), null],
  [10, 'coarser', 1, scale(1, 10, 0.4), null],
] as const)('turns %d %s by %d steps', (from, way, steps, grinder, expected) => {
  expect(turnGrind(from, way, steps, grinder)).toBe(expected);
});

it('turns the other way on a scale where higher is finer', () => {
  const higher: GrinderScale = { ...scale(0, 40, 1), scaleDirection: 'higher_is_finer' };
  expect(turnGrind(20, 'finer', 2, higher)).toBe(22);
  expect(turnGrind(20, 'coarser', 2, higher)).toBe(18);
  expect(turnGrind(40, 'finer', 1, higher)).toBeNull();
});

it('says which way and how far it is between two settings', () => {
  const higher: GrinderScale = { ...scale(0, 40, 1), scaleDirection: 'higher_is_finer' };
  expect(turnBetween(4, 3.7, scale(0, 10, 0.1))).toEqual({ way: 'finer', steps: 3 });
  expect(turnBetween(20, 18, higher)).toEqual({ way: 'coarser', steps: 2 });
  expect(turnBetween(4.35, 4.4, scale(0, 10, 0.4))).toEqual({ way: 'coarser', steps: 1 });
  expect(turnBetween(4, 4, higher)).toBeNull();
});
