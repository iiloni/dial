import type { Coffee } from '@dial/shared';
import { expect, it } from 'vitest';
import {
  coffeeChanges,
  coffeeDraftOf,
  coffeeErrors,
  coffeeValues,
  newCoffeeDraft,
} from './coffeeDraft';

const coffee = { ...coffeeValues(newCoffeeDraft('Kenya')), id: 'a', archivedAt: null } as never;
const kenya = coffee as Coffee;

it('sends only what was changed', () => {
  const draft = coffeeDraftOf(kenya);
  expect(coffeeChanges(draft, kenya)).toBeNull();
  expect(coffeeChanges({ ...draft, roaster: ' Harbor ' }, kenya)).toEqual({ roaster: 'Harbor' });
});

it('sends both peak days, and the class with its caffeine', () => {
  const draft = coffeeDraftOf(kenya);
  expect(coffeeChanges({ ...draft, peak: { start: 6, end: 28 } }, kenya)).toEqual({
    peakStartDays: 6,
    peakEndDays: 28,
  });
  expect(
    coffeeChanges({ ...draft, caffeineClass: 'custom', caffeinePercent: 1.35 }, kenya),
  ).toEqual({ caffeineClass: 'custom', customCaffeineFraction: 0.0135 });
});

it('says what is wrong', () => {
  expect(coffeeErrors(newCoffeeDraft('Kenya'))).toEqual({});
  const wrong = {
    ...newCoffeeDraft(' '),
    caffeineClass: 'custom' as const,
    peak: { start: 9, end: 9 },
  };
  expect(Object.keys(coffeeErrors(wrong)).toSorted()).toEqual(['caffeine', 'name', 'peak']);
});
