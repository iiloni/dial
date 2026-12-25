import { expect, it } from 'vitest';
import { nextServings } from './servings';

it('goes in quarters up to one, and in whole ones from there', () => {
  const up = [0];
  while ((up.at(-1) ?? 0) < 3) up.push(nextServings(up.at(-1) ?? 0, 1));
  expect(up).toEqual([0, 0.25, 0.5, 0.75, 1, 2, 3]);
  const down = [3];
  while ((down.at(-1) ?? 0) > 0) down.push(nextServings(down.at(-1) ?? 0, -1));
  expect(down).toEqual([3, 2, 1, 0.75, 0.5, 0.25, 0]);
});

it('goes on from a typed number to the next step on the way', () => {
  expect(nextServings(0.3, 1)).toBe(0.5);
  expect(nextServings(0.3, -1)).toBe(0.25);
  expect(nextServings(1.5, 1)).toBe(2);
  expect(nextServings(1.5, -1)).toBe(1);
});
