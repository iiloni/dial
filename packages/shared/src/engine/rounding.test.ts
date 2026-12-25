import { describe, expect, it } from 'vitest';
import { fix6, roundTo } from './rounding';

describe('rounding', () => {
  it.each([
    [1.005, 2, 1.01],
    [43.5, 0, 44],
    [4.35 / 0.1, 0, 44],
    [-0.5, 0, 0],
    [1.4449, 2, 1.44],
  ])('rounds %d to %d decimals, half up', (x, digits, expected) => {
    expect(roundTo(x, digits)).toBeCloseTo(expected, 10);
  });

  it('removes floating-point noise and nothing more', () => {
    expect(fix6(0.1 + 0.2)).toBe(0.3);
    expect(fix6(0.123456)).toBe(0.123456);
  });
});
