import type { Bag } from '@dial/shared';
import { expect, it } from 'vitest';
import { bagChanges, bagDraftOf, bagErrors, bagValues, newBagDraft } from './bagDraft';

const bag = {
  id: '0199f2aa-0000-7000-8000-000000000001',
  initialWeightGrams: 1000,
  remainingWeightGrams: 1000,
  priceCents: 2900,
  currency: 'USD',
  roastDate: '2026-12-01',
  purchaseDate: null,
  openedDate: '2026-12-05',
  notes: null,
} as Bag;

it('starts a new bag like the last one, but for its dates', () => {
  expect(newBagDraft('USD', '2026-12-25', bag)).toMatchObject({
    weightGrams: 1000,
    price: '29.00',
    roastDate: null,
    openedDate: '2026-12-25',
  });
  // A price in another currency is not this one's.
  expect(newBagDraft('EUR', '2026-12-25', bag)).toMatchObject({ price: '', currency: 'EUR' });
  expect(newBagDraft('EUR', '2026-12-25').weightGrams).toBe(250);
});

it('sends only what was changed', () => {
  const draft = bagDraftOf(bag, 'EUR');
  expect(bagChanges(draft, bag, true)).toBeNull();
  expect(bagChanges({ ...draft, notes: ' Gift ' }, bag, true)).toEqual({ notes: 'Gift' });
  expect(bagChanges({ ...draft, price: '30' }, bag, true)).toEqual({
    priceCents: 3000,
    currency: 'USD',
  });
});

it('corrects what is left with what it came with, until some was used', () => {
  const draft = { ...bagDraftOf(bag, 'USD'), weightGrams: 900 };
  expect(bagChanges(draft, bag, true)).toEqual({
    initialWeightGrams: 900,
    remainingWeightGrams: 900,
  });
  expect(bagChanges(draft, bag, false)).toEqual({
    initialWeightGrams: 900,
  });
});

it('gives a bag without a price the currency new bags have, once it gets one', () => {
  const free = { ...bag, priceCents: null };
  const draft = bagDraftOf(free, 'EUR');
  expect(draft.currency).toBe('EUR');
  expect(bagChanges(draft, free, true)).toBeNull();
  expect(bagChanges({ ...draft, price: '12,5' }, free, true)).toEqual({
    priceCents: 1250,
    currency: 'EUR',
  });
});

it('says what is wrong, and takes no price for none', () => {
  const draft = newBagDraft('USD', '2026-12-25');
  expect(bagErrors(draft)).toEqual({});
  expect(bagValues(draft).priceCents).toBeNull();
  expect(Object.keys(bagErrors({ ...draft, weightGrams: null, price: 'ten' }))).toEqual([
    'weightGrams',
    'price',
  ]);
});
