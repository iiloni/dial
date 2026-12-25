import type { BagStatus } from '../lists';
import { dayNumber, type Instant, instantMs, localDay } from './days';

/** How fast frozen beans age, beside beans on the counter. */
const FROZEN_RATE = 0.08;

/** Beans of one bag that share an age: what is out of the freezer, or a portion by its id. */
export type Lot = 'counter' | (string & {});

export type AgedPortion = {
  id: string;
  frozenAt: Instant;
  thawedAt: Instant | null;
  thawShare: number | null;
};

export type AgeInput = {
  roastDate: string | null;
  /** Every portion of this bag, and of no other. */
  portions: readonly AgedPortion[];
  at: Instant;
  zone: string;
  lot: Lot;
};

export type BeanAge = {
  /** Days since the roast. */
  elapsed: number;
  /** How many of those the beans spent frozen: F in the document. */
  frozen: number;
  effective: number;
};

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** The age of a lot and what it is made of, or null without a roast date ("Effective bean age"). */
export function beanAge({ roastDate, portions, at, zone, lot }: AgeInput): BeanAge | null {
  if (roastDate === null) return null;
  const roast = dayNumber(roastDate);
  const now = Math.max(roast, localDay(at, zone));
  const atMs = instantMs(at);

  // Instants say what came first, and local days only how long it took: local time runs backwards
  // in the hour that repeats, where it would undo a thaw that has just happened.
  const stays = portions
    .map(({ id, frozenAt, thawedAt, thawShare }) => {
      const thawedMs = thawedAt === null ? Number.POSITIVE_INFINITY : instantMs(thawedAt);
      const thawed = thawedAt !== null && thawedMs <= atMs;
      const start = Math.max(roast, localDay(frozenAt, zone));
      const end = thawed ? localDay(thawedAt, zone) : now;
      const days = Math.max(0, end - start);
      return { id, thawShare, frozenMs: instantMs(frozenAt), thawedMs, thawed, days };
    })
    .filter(({ frozenMs }) => frozenMs <= atMs);

  // The counter's F from each thaw on, oldest first.
  const mixes: { fromMs: number; frozen: number }[] = [];
  const counterAt = (ms: number) => mixes.findLast(({ fromMs }) => fromMs <= ms)?.frozen ?? 0;

  const thawed = stays
    .filter((stay) => stay.thawed && stay.days > 0)
    .sort((a, b) => a.thawedMs - b.thawedMs || byText(a.id, b.id));
  for (const { frozenMs, thawedMs, thawShare, days } of thawed) {
    const counter = counterAt(thawedMs);
    // A portion froze before it thawed, so every mix its own F depends on is already in the list.
    const own = counterAt(frozenMs) + days;
    mixes.push({ fromMs: thawedMs, frozen: counter + (thawShare ?? 0) * (own - counter) });
  }

  const own = stays.find(({ id }) => id === lot);
  const elapsed = now - roast;
  const frozen = Math.min(elapsed, own ? counterAt(own.frozenMs) + own.days : counterAt(atMs));
  return { elapsed, frozen, effective: elapsed - (1 - FROZEN_RATE) * frozen };
}

/** The effective age of a lot in days, unrounded, or null without a roast date. */
export function effectiveAge(input: AgeInput) {
  return beanAge(input)?.effective ?? null;
}

/** The open portion with beans in it that was frozen first, or null: what a frozen bag is used from. */
export function firstOpenPortion<
  P extends Pick<AgedPortion, 'id' | 'frozenAt' | 'thawedAt'> & { weightGrams: number },
>(portions: readonly P[]): P | null {
  const open = portions.filter(({ thawedAt, weightGrams }) => thawedAt === null && weightGrams > 0);
  open.sort((a, b) => instantMs(a.frozenAt) - instantMs(b.frozenAt) || byText(a.id, b.id));
  return open[0] ?? null;
}

/** The lot whose age a bag shows ("Which age is shown"). */
export function shownLot(status: BagStatus, portions: Parameters<typeof firstOpenPortion>[0]): Lot {
  return (status === 'frozen' && firstOpenPortion(portions)?.id) || 'counter';
}

/**
 * The lot a brew was ground from, whose age at `brewedAt` is the brew's. A portion that had been
 * thawed by then was on the counter.
 */
export function brewLot(
  brew: { brewedAt: Instant; groundFrozen: boolean; freezeIntervalId: string | null },
  portions: readonly Pick<AgedPortion, 'id' | 'thawedAt'>[],
): Lot {
  if (!brew.groundFrozen) return 'counter';
  const brewed = instantMs(brew.brewedAt);
  const portion = portions.find(({ id }) => id === brew.freezeIntervalId);
  if (!portion) return 'counter';
  return portion.thawedAt === null || brewed < instantMs(portion.thawedAt) ? portion.id : 'counter';
}
