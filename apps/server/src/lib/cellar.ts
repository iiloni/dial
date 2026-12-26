import {
  type BagWeights,
  bagAfter,
  bagWithout,
  type CreateBag,
  type Freeze,
  freezeFromCounter,
  movePortion,
  splitPortion,
  type ThawPart,
  type UpdateBag,
  type UpdateFreezeInterval,
} from '@dial/shared';
import { and, eq, type InferSelectModel } from 'drizzle-orm';
import type { Transaction } from '../db/client';
import { bags, coffees, freezeIntervals } from '../db/schema';
import { lockBar } from './bars';
import { forgetInBrews, refuseWhileBrewed, removeBrewsOf } from './brewRefs';
import { alreadyMade, notAfter, refuse, type WriteResult } from './writes';

/**
 * Bags and their frozen portions. Every write here locks the bag first, so that the weights it
 * works with are the last ones, and saves it, so that the bag is part of the answered txid also
 * when a repeat moves nothing. What moves where is worked out in `weights.ts` of `@dial/shared`.
 */

type BagRow = InferSelectModel<typeof bags>;
type PortionRow = InferSelectModel<typeof freezeIntervals>;
/** A bag, locked, with all its portions as they are under that lock. */
export type LockedBag = { bag: BagRow; portions: PortionRow[] };

type Write = Promise<WriteResult>;

const bagIn = (barId: string, id: string) => and(eq(bags.barId, barId), eq(bags.id, id));
const portionIn = (barId: string, id: string) =>
  and(eq(freezeIntervals.barId, barId), eq(freezeIntervals.id, id));

/** Locks a bag for a write that may move its weight, or null when it is gone. */
export async function lockBag(
  tx: Transaction,
  barId: string,
  bagId: string,
): Promise<LockedBag | null> {
  const [bag] = await tx.select().from(bags).where(bagIn(barId, bagId)).for('no key update');
  if (!bag) return null;
  const portions = await tx
    .select()
    .from(freezeIntervals)
    .where(and(eq(freezeIntervals.barId, barId), eq(freezeIntervals.bagId, bagId)));
  return { bag, portions };
}

/** Stores what a write made of a locked bag, and touches it when that is what it was. */
export async function saveBag(
  tx: Transaction,
  { barId, id }: Pick<BagRow, 'barId' | 'id'>,
  changes: BagWeights & Partial<Omit<BagRow, 'barId' | 'id'>>,
) {
  await tx.update(bags).set(changes).where(bagIn(barId, id));
}

/** Locks the bag of a portion. Null when the portion is gone, also when it went meanwhile. */
async function lockPortion(tx: Transaction, barId: string, id: string) {
  // A portion never moves to another bag, so its bag can be read before the lock.
  const [found] = await tx
    .select({ bagId: freezeIntervals.bagId })
    .from(freezeIntervals)
    .where(portionIn(barId, id));
  const locked = found && (await lockBag(tx, barId, found.bagId));
  const portion = locked?.portions.find((one) => one.id === id);
  return locked && portion ? { ...locked, portion } : null;
}

export async function addBag(tx: Transaction, barId: string, values: CreateBag): Write {
  const [coffee] = await tx
    .select({ id: coffees.id })
    .from(coffees)
    .where(and(eq(coffees.barId, barId), eq(coffees.id, values.coffeeId)))
    .for('key share');
  if (!coffee) refuse(404, 'That coffee is gone');
  const { remainingWeightGrams = values.initialWeightGrams } = values;
  const weights = bagAfter({ ...values, remainingWeightGrams, finishedAt: null }, []);
  const added = await tx
    .insert(bags)
    .values({ ...values, ...weights, barId })
    .onConflictDoNothing()
    .returning({ id: bags.id });
  return added.length ? 'written' : alreadyMade(tx, bags, bagIn(barId, values.id));
}

/** Adjust Weight is one of these: it says what is on the counter, whatever was there. */
export async function editBag(
  tx: Transaction,
  barId: string,
  id: string,
  { finished, ...changes }: UpdateBag,
): Write {
  const locked = await lockBag(tx, barId, id);
  if (!locked) refuse(404, 'That bag is gone');
  const { bag, portions } = locked;
  let { finishedAt } = bag;
  if (finished !== undefined) finishedAt = finished ? (finishedAt ?? new Date()) : null;
  const weights = bagAfter({ ...bag, ...changes, finishedAt }, portions);
  await saveBag(tx, bag, { ...changes, finishedAt, ...weights });
  return 'written';
}

/** Its portions go with it, and its brews, which can only be deleted ones. */
export async function removeBag(tx: Transaction, barId: string, id: string): Write {
  await lockBar(tx, barId);
  if (!(await lockBag(tx, barId, id))) return 'gone';
  await refuseWhileBrewed(tx, barId, 'bag', id);
  await removeBrewsOf(tx, barId, 'bag', id);
  await tx.delete(bags).where(bagIn(barId, id));
  return 'written';
}

export async function freeze(tx: Transaction, barId: string, values: Freeze): Write {
  const { bagId, frozenAt, weightGrams, ...rest } = values;
  const locked = await lockBag(tx, barId, bagId);
  if (!locked) refuse(404, 'That bag is gone');
  const { bag, portions } = locked;
  // Sent again: its beans are in the freezer already, and can have emptied the counter.
  const sentBefore = () => alreadyMade(tx, freezeIntervals, portionIn(barId, values.id));
  if (portions.some(({ id }) => id === values.id)) return sentBefore();
  const frozen = freezeFromCounter(bag, portions, weightGrams);
  if (!frozen) return 'nothing';
  const added = await tx
    .insert(freezeIntervals)
    .values({
      ...rest,
      ...frozen.portion,
      barId,
      bagId,
      frozenAt: notAfter(new Date(), frozenAt),
    })
    .onConflictDoNothing()
    .returning({ id: freezeIntervals.id });
  if (!added.length) return sentBefore();
  await saveBag(tx, bag, frozen.bag);
  return 'written';
}

export async function thawPart(tx: Transaction, barId: string, values: ThawPart): Write {
  const { id, splitFrom, weightGrams, thawedAt } = values;
  // Sent again: its beans are on the counter already. What it came from can be gone since.
  const sentBefore = () => alreadyMade(tx, freezeIntervals, portionIn(barId, id));
  const locked = await lockPortion(tx, barId, splitFrom);
  if (!locked || locked.portions.some((one) => one.id === id)) return sentBefore();
  const { bag, portions, portion: from } = locked;
  const thawed = splitPortion(bag, portions, from, weightGrams);
  if (!thawed) return 'nothing';
  const { bagId, frozenAt, note } = from;
  const added = await tx
    .insert(freezeIntervals)
    .values({
      ...thawed.portion,
      barId,
      id,
      bagId,
      frozenAt,
      note,
      thawedAt: notBefore(frozenAt, notAfter(new Date(), thawedAt)),
    })
    .onConflictDoNothing()
    .returning({ id: freezeIntervals.id });
  if (!added.length) return sentBefore();
  await tx.update(freezeIntervals).set(thawed.from).where(portionIn(barId, splitFrom));
  await saveBag(tx, bag, thawed.bag);
  return 'written';
}

/** The device that thaws may have a clock behind the one that froze. */
const notBefore = (start: Date, instant: Date) => (instant < start ? start : instant);

export async function editPortion(
  tx: Transaction,
  barId: string,
  id: string,
  { frozenAt, thawedAt, ...changes }: UpdateFreezeInterval,
): Write {
  const locked = await lockPortion(tx, barId, id);
  if (!locked) refuse(404, 'That portion is gone');
  const { bag, portions, portion } = locked;
  const now = new Date();
  // The two dates are one field: the schema lets neither come alone.
  const dates =
    frozenAt === undefined
      ? undefined
      : {
          frozenAt: notAfter(now, frozenAt),
          thawedAt: thawedAt ? notAfter(now, thawedAt) : null,
        };
  const to = (dates ?? portion).thawedAt === null ? 'freezer' : 'counter';
  const moved = movePortion(bag, portions, portion, to);
  await tx
    .update(freezeIntervals)
    .set({ ...changes, ...dates, ...moved.portion })
    .where(portionIn(barId, id));
  await saveBag(tx, bag, moved.bag);
  return 'written';
}

export async function removePortion(tx: Transaction, barId: string, id: string): Write {
  await lockBar(tx, barId);
  const locked = await lockPortion(tx, barId, id);
  if (!locked) return 'gone';
  const { bag, portions, portion } = locked;
  await forgetInBrews(tx, barId, 'portion', id);
  await tx.delete(freezeIntervals).where(portionIn(barId, id));
  await saveBag(tx, bag, bagWithout(bag, portions, portion));
  return 'written';
}
