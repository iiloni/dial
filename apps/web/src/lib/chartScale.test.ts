import { expect, it } from 'vitest';
import { linearScale, linePath, niceTicks } from './chartScale';

it('maps values onto pixels, also upside down and with nothing between them', () => {
  const y = linearScale([0, 200], [100, 20]);
  expect([0, 50, 200].map(y)).toEqual([100, 80, 20]);
  expect(linearScale([5, 5], [10, 90])(5)).toBe(10);
});

it.each([
  [0, 188, 3, [0, 100, 200]],
  [0, 50, 3, [0, 20, 40, 60]],
  [0, 150, 3, [0, 50, 100, 150]],
  [3.9, 4.6, 4, [3.8, 4, 4.2, 4.4, 4.6]],
  [0, 0, 3, [0]],
])('covers %d to %d in about %d round steps', (min, max, count, ticks) => {
  expect(niceTicks(min, max, count)).toEqual(ticks);
});

it('writes a line', () => {
  expect(
    linePath([
      { x: 0, y: 1.25 },
      { x: 10.04, y: 3 },
    ]),
  ).toBe('M0.0 1.3L10.0 3.0');
});
