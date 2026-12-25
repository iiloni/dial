import { type Bag, updateBagSchema } from '@dial/shared';
import { changedValues } from '@/lib/changedValues';
import { moneyInput, parseMoney } from '@/lib/money';

/** What the form of a bag holds while it is filled in. */
export type BagDraft = {
  weightGrams: number | null;
  /** As typed, in `currency`. */
  price: string;
  currency: string;
  roastDate: string | null;
  purchaseDate: string | null;
  openedDate: string | null;
  notes: string;
};

/** What a bag weighs until someone says otherwise. */
export const USUAL_WEIGHT = 250;

/**
 * A new bag, like the last one of its coffee: the same weight, and the price where that is in the
 * currency new bags have. It is in use from today, and its roast date is asked for.
 */
export function newBagDraft(currency: string, today: string, last?: Bag): BagDraft {
  const sameMoney = last?.currency === currency ? last.priceCents : null;
  return {
    weightGrams: last?.initialWeightGrams ?? USUAL_WEIGHT,
    price: sameMoney === null ? '' : moneyInput(sameMoney, currency),
    currency,
    roastDate: null,
    purchaseDate: null,
    openedDate: today,
    notes: '',
  };
}

/** A bag as its form starts. One without a price gets the currency new bags have. */
export const bagDraftOf = (bag: Bag, currency: string): BagDraft => ({
  weightGrams: bag.initialWeightGrams,
  price: bag.priceCents === null ? '' : moneyInput(bag.priceCents, bag.currency),
  currency: bag.priceCents === null ? currency : bag.currency,
  roastDate: bag.roastDate,
  purchaseDate: bag.purchaseDate,
  openedDate: bag.openedDate,
  notes: bag.notes ?? '',
});

/** What is wrong with a draft, by field, in words for under it. */
export function bagErrors({ weightGrams, price, currency }: BagDraft) {
  return {
    ...(weightGrams === null && { weightGrams: 'Say how much is in the bag.' }),
    ...(price.trim() !== '' &&
      !(Number(parseMoney(price, currency)) <= 100_000_000) && {
        price: 'Use an amount such as 16.50.',
      }),
  };
}
export type BagErrors = ReturnType<typeof bagErrors>;

/** The fields of a draft without errors. */
export function bagValues(draft: BagDraft) {
  const { weightGrams, price, currency, notes, ...dates } = draft;
  return {
    ...dates,
    initialWeightGrams: weightGrams ?? USUAL_WEIGHT,
    priceCents: price.trim() === '' ? null : (parseMoney(price, currency) ?? null),
    currency,
    notes: notes.trim() || null,
  };
}

/**
 * What a draft changes of the bag it was made from, or null for nothing. While none of its beans
 * have been used, correcting what the bag came with corrects what is left too.
 */
export function bagChanges(draft: BagDraft, bag: Bag) {
  const values = updateBagSchema.parse(bagValues(draft));
  // The currency alone says nothing without a price.
  if (values.priceCents === null && bag.priceCents === null) values.currency = bag.currency;
  const changes = changedValues(values, bag, [['priceCents', 'currency']]);
  const { initialWeightGrams } = changes ?? {};
  const unused = bag.remainingWeightGrams === bag.initialWeightGrams;
  if (!changes || initialWeightGrams === undefined || !unused) return changes;
  return { ...changes, remainingWeightGrams: initialWeightGrams };
}
