import type { Instant } from './engine/days';
import { roundTo } from './engine/rounding';
import type { BagStatus } from './lists';

/**
 * Where the beans of a bag are: on the counter (`remainingWeightGrams`) or in a portion in the
 * freezer, never in both. The device and the server both move weight only with these functions, so
 * what a device shows offline is what the server will answer (docs/data-model.md, "Frozen
 * portion"). They change nothing they are given.
 */

export const MAX_WEIGHT_GRAMS = 50_000;

/** What these functions read of a bag, as a device or the server has it. */
export type WeighedBag = {
  remainingWeightGrams: number;
  openedDate: string | null;
  finishedAt: Instant | null;
};

/** What they read of a portion. */
export type WeighedPortion = { thawedAt: Instant | null; weightGrams: number };

/** The bag's own fields that follow from a move. */
export type BagWeights = { remainingWeightGrams: number; status: BagStatus };

const grams = (weight: number) => roundTo(weight, 1);

/** What a bag has in the freezer: its open portions. */
export const frozenWeight = (portions: readonly WeighedPortion[]) =>
  grams(portions.reduce((sum, p) => (p.thawedAt === null ? sum + p.weightGrams : sum), 0));

/** The status a bag is stored with, from the bag and what it has in the freezer. */
export function bagStatus(bag: WeighedBag, frozenGrams: number): BagStatus {
  if (bag.finishedAt !== null) return 'finished';
  if (bag.remainingWeightGrams <= 0 && frozenGrams > 0) return 'frozen';
  return bag.openedDate === null ? 'resting' : 'active';
}

/** What a balance really gives when `wanted` is taken from it: it never falls below 0. */
export const takeWeight = (held: number, wanted: number) =>
  grams(Math.max(0, Math.min(held, wanted)));

/**
 * What a balance of `held` is once the same is done to it as took another one from `before` to
 * `after`: weights change by difference (ADR 0003).
 */
export const moveWeight = (held: number, before: number, after: number) =>
  grams(Math.max(0, held + after - before));

/**
 * The bag once weight has moved: by how much each of its two places changed. A brew takes from one
 * of them, and a freeze or thaw takes from one what it adds to the other. Give the bag with its
 * other changes, such as a new `openedDate`, and all its portions as they were before.
 */
export function bagAfter(
  bag: WeighedBag,
  portions: readonly WeighedPortion[],
  moved: { counter?: number; frozen?: number } = {},
): BagWeights {
  const remainingWeightGrams = grams(bag.remainingWeightGrams + (moved.counter ?? 0));
  const frozen = grams(frozenWeight(portions) + (moved.frozen ?? 0));
  return { remainingWeightGrams, status: bagStatus({ ...bag, remainingWeightGrams }, frozen) };
}

/**
 * Freeze: takes `wanted`, or everything, from the counter into a new portion. Null with nothing on
 * the counter.
 */
export function freezeFromCounter(
  bag: WeighedBag,
  portions: readonly WeighedPortion[],
  wanted = Number.POSITIVE_INFINITY,
) {
  const weightGrams = takeWeight(bag.remainingWeightGrams, wanted);
  if (weightGrams === 0) return null;
  return {
    bag: bagAfter(bag, portions, { counter: -weightGrams, frozen: weightGrams }),
    portion: { weightGrams },
  };
}

/** The part of the counter that beans make up once they are added to it. */
function shareOf(weightGrams: number, counter: number) {
  const total = weightGrams + counter;
  return total === 0 ? 1 : roundTo(weightGrams / total, 4);
}

/**
 * Thaws an open portion whole, or puts a thawed one back into the freezer, as far as the counter
 * still has its beans. One that is already as asked moves nothing, so a repeat is harmless.
 */
export function movePortion(
  bag: WeighedBag,
  portions: readonly WeighedPortion[],
  portion: WeighedPortion & { thawShare: number | null },
  to: 'counter' | 'freezer',
) {
  const { weightGrams, thawShare } = portion;
  if ((portion.thawedAt === null) === (to === 'freezer'))
    return { bag: bagAfter(bag, portions), portion: { weightGrams, thawShare } };
  if (to === 'counter')
    return {
      bag: bagAfter(bag, portions, { counter: weightGrams, frozen: -weightGrams }),
      portion: { weightGrams, thawShare: shareOf(weightGrams, bag.remainingWeightGrams) },
    };
  const back = takeWeight(bag.remainingWeightGrams, weightGrams);
  return {
    bag: bagAfter(bag, portions, { counter: -back, frozen: back }),
    portion: { weightGrams: back, thawShare: null },
  };
}

/**
 * Thaws `wanted` of an open portion, as a new portion that is thawed at once. Null when it has
 * been thawed or holds nothing.
 */
export function splitPortion(
  bag: WeighedBag,
  portions: readonly WeighedPortion[],
  from: WeighedPortion,
  wanted: number,
) {
  const weightGrams = from.thawedAt === null ? takeWeight(from.weightGrams, wanted) : 0;
  if (weightGrams === 0) return null;
  return {
    bag: bagAfter(bag, portions, { counter: weightGrams, frozen: -weightGrams }),
    from: { weightGrams: grams(from.weightGrams - weightGrams) },
    portion: { weightGrams, thawShare: shareOf(weightGrams, bag.remainingWeightGrams) },
  };
}

/** The bag once a portion is removed: an open one's beans go back on the counter. */
export function bagWithout(
  bag: WeighedBag,
  portions: readonly WeighedPortion[],
  portion: WeighedPortion,
) {
  const back = portion.thawedAt === null ? portion.weightGrams : 0;
  return bagAfter(bag, portions, { counter: back, frozen: -back });
}

/**
 * Where a brew takes its dose from, and where it goes when the brew is undone: the portion it
 * names while that is open, or null for the counter (docs/data-model.md, "Which balance a brew
 * takes from").
 */
export function brewSource<P extends Pick<WeighedPortion, 'thawedAt'> & { id: string }>(
  { freezeIntervalId }: { freezeIntervalId: string | null },
  portions: readonly P[],
): P | null {
  const portion = portions.find(({ id }) => id === freezeIntervalId);
  return portion && portion.thawedAt === null ? portion : null;
}

/** A bag with all its portions, as a brew finds or leaves them. */
export type Cellar<B extends WeighedBag, P extends WeighedPortion & { id: string }> = {
  bag: B;
  portions: readonly P[];
};

/** Adds grams to a brew's source, or takes them from it when they are below 0. */
function atSource<B extends WeighedBag, P extends WeighedPortion & { id: string }>(
  { bag, portions }: Cellar<B, P>,
  source: P | null,
  added: number,
): Cellar<B, P> {
  const moved = source ? { frozen: added } : { counter: added };
  return {
    bag: { ...bag, ...bagAfter(bag, portions, moved) },
    portions: portions.map((portion) =>
      portion.id === source?.id
        ? { ...portion, weightGrams: grams(portion.weightGrams + added) }
        : portion,
    ),
  };
}

/** Takes a dose, or as much of it as its source holds, which is what the brew then has. */
export function takeDose<B extends WeighedBag, P extends WeighedPortion & { id: string }>(
  cellar: Cellar<B, P>,
  brew: { freezeIntervalId: string | null; doseGrams: number },
) {
  const source = brewSource(brew, cellar.portions);
  const held = source ? source.weightGrams : cellar.bag.remainingWeightGrams;
  const deductedGrams = takeWeight(held, brew.doseGrams);
  return { deductedGrams, cellar: atSource(cellar, source, -deductedGrams) };
}

/** Gives back what a brew took, to its source as that is by now. */
export function giveBackDose<B extends WeighedBag, P extends WeighedPortion & { id: string }>(
  cellar: Cellar<B, P>,
  brew: { freezeIntervalId: string | null; deductedGrams: number },
) {
  return atSource(cellar, brewSource(brew, cellar.portions), brew.deductedGrams);
}
