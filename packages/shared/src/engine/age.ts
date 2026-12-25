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

  const stays = portions.map((portion) => {
    const start = Math.max(roast, localDay(portion.frozenAt, zone));
    const end =
      portion.thawedAt === null
        ? Number.POSITIVE_INFINITY
        : Math.max(start, localDay(portion.thawedAt, zone));
    return { id: portion.id, thawShare: portion.thawShare, start, end };
  });

  // The counter's F from each thaw on, oldest first.
  const mixes: { from: number; frozen: number }[] = [];
  const counterAt = (day: number) => mixes.findLast(({ from }) => from <= day)?.frozen ?? 0;
  const portionAt = (stay: { start: number; end: number }, day: number) =>
    counterAt(Math.min(stay.start, day)) + Math.max(0, Math.min(day, stay.end) - stay.start);

  const thawed = stays
    .filter(({ start, end }) => start < end && end <= now)
    .sort((a, b) => a.end - b.end || byText(a.id, b.id));
  for (const stay of thawed) {
    const counter = counterAt(stay.end);
    // A portion froze before it thawed, so every mix its own F depends on is already in the list.
    const frozen = counter + (stay.thawShare ?? 0) * (portionAt(stay, stay.end) - counter);
    mixes.push({ from: stay.end, frozen });
  }

  const own = stays.find(({ id }) => id === lot);
  const frozen = own ? portionAt(own, now) : counterAt(now);
  const elapsed = now - roast;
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

/** The lot a brew was ground from, whose age at `brewedAt` is the brew's. */
export function brewLot(brew: { groundFrozen: boolean; freezeIntervalId: string | null }): Lot {
  return (brew.groundFrozen && brew.freezeIntervalId) || 'counter';
}
