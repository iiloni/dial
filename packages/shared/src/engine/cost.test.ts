import { expect, it } from 'vitest';
import { costPerCup, doseCost } from './cost';

const bag = { id: 'bag', priceCents: 2200, initialWeightGrams: 250 };
const brew = (doseGrams: number, changes = {}) => ({
  bagId: 'bag',
  doseGrams,
  deletedAt: null as string | null,
  ...changes,
});

it('prices a dose', () => {
  expect(doseCost(bag, 18)).toBe(158);
  expect(doseCost({ ...bag, priceCents: 0 }, 18)).toBe(0);
  expect(doseCost({ ...bag, priceCents: null }, 18)).toBeNull();
});

it('prices a cup by the mean dose of the brews that count', () => {
  const brews = [
    brew(18),
    brew(20),
    brew(100, { deletedAt: '2026-12-01T12:00:00.000Z' }),
    brew(100, { bagId: 'other' }),
  ];
  expect(costPerCup(bag, brews)).toBe(167);
  expect(costPerCup(bag, brews.slice(2))).toBeNull();
  expect(costPerCup(bag, [])).toBeNull();
  expect(costPerCup({ ...bag, priceCents: null }, brews)).toBeNull();
});
