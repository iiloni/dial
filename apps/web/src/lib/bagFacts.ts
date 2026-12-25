import {
  type Bag,
  type BagStatus,
  type Coffee,
  type FreezeInterval,
  frozenWeight,
} from '@dial/shared';
import { type BeanAge, beanAge, type Lot, shownLot } from '@dial/shared/engine/age';
import { daysSinceOpened, type Instant } from '@dial/shared/engine/days';
import { type FreshnessBadge, freshnessBadge } from '@dial/shared/engine/freshness';

/** What a page shows of a bag that its row does not have: all of it follows from the rows. */
export type BagFacts = {
  bag: Bag;
  coffee: Coffee;
  /** All of its portions, in the order they were frozen: empty and thawed ones too. */
  portions: readonly FreezeInterval[];
  /** In the freezer with beans in them, in the order they were frozen. */
  open: FreezeInterval[];
  /** Thawed ones, the last first. */
  thawed: FreezeInterval[];
  /** In grams, all open portions together. */
  frozen: number;
  /** Whose age is shown: the counter's, or that of the portion a frozen bag is used from. */
  lot: Lot;
  /** Of `lot`, or null without a roast date. */
  age: BeanAge | null;
  badge: FreshnessBadge;
  /** Null for a bag that has not been opened. */
  openedDays: number | null;
};

/** `portions` are this bag's alone, in the order they were frozen. */
export function bagFacts(
  bag: Bag,
  coffee: Coffee,
  portions: readonly FreezeInterval[],
  { at, zone }: { at: Instant; zone: string },
): BagFacts {
  const lot = shownLot(bag.status, portions);
  const age = beanAge({ roastDate: bag.roastDate, portions, at, zone, lot });
  const openedDays = daysSinceOpened(bag.openedDate, at, zone);
  return {
    bag,
    coffee,
    portions,
    open: portions.filter(({ thawedAt, weightGrams }) => thawedAt === null && weightGrams > 0),
    thawed: portions
      .filter(({ thawedAt }) => thawedAt !== null)
      .sort((a, b) => ((a.thawedAt ?? '') < (b.thawedAt ?? '') ? 1 : -1)),
    frozen: frozenWeight(portions),
    lot,
    age,
    openedDays,
    badge: freshnessBadge({
      status: bag.status,
      age: age?.effective ?? null,
      coffee,
      daysSinceOpened: openedDays,
    }),
  };
}

/** The same bag as the engine's `brewHistory` and `nextBrew` take it. */
export const historyBag = ({ bag, coffee, portions }: BagFacts) => ({ ...bag, coffee, portions });

/** Bags in use come first, then those that could be next. */
export const STATUS_ORDER: readonly BagStatus[] = ['active', 'resting', 'frozen', 'finished'];
export const statusRank = (status: BagStatus) => STATUS_ORDER.indexOf(status);

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * A coffee's bags as they are listed: by status, and in each the oldest roast first, which is the
 * one to use up. Undated ones follow, and finished bags go from the last one back.
 */
export function compareBags({ bag: a }: BagFacts, { bag: b }: BagFacts) {
  const byStatus = statusRank(a.status) - statusRank(b.status);
  if (byStatus !== 0) return byStatus;
  if (a.status === 'finished')
    return byText(b.finishedAt ?? '', a.finishedAt ?? '') || byText(b.id, a.id);
  return byText(a.roastDate ?? '~', b.roastDate ?? '~') || byText(a.id, b.id);
}
