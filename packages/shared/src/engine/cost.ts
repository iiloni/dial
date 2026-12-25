import type { Instant } from './days';
import { roundTo } from './rounding';

export type PricedBag = { priceCents: number | null; initialWeightGrams: number };

/** What a dose cost in the currency's minor unit, or null without a price ("Cost"). */
export function doseCost({ priceCents, initialWeightGrams }: PricedBag, doseGrams: number) {
  if (priceCents === null) return null;
  return roundTo((priceCents * doseGrams) / initialWeightGrams, 0);
}

/** A bag's mean cost of a brew, or null without a price or brews. Other bags' brews are ignored. */
export function costPerCup(
  bag: PricedBag & { id: string },
  brews: readonly { bagId: string; doseGrams: number; deletedAt: Instant | null }[],
) {
  const doses = brews
    .filter(({ bagId, deletedAt }) => bagId === bag.id && deletedAt === null)
    .map(({ doseGrams }) => doseGrams);
  if (doses.length === 0) return null;
  return doseCost(bag, doses.reduce((sum, dose) => sum + dose, 0) / doses.length);
}
