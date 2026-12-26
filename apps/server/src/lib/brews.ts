import {
  type BrewChanges,
  type BrewRows,
  type CreateBrew,
  planBrew,
  planBrewEdit,
  type UpdateBrew,
} from '@dial/shared';
import { and, eq } from 'drizzle-orm';
import type { Transaction } from '../db/client';
import {
  brewers,
  brewLogs,
  caffeineEntries,
  coffees,
  freezeIntervals,
  grinders,
} from '../db/schema';
import { lockBar } from './bars';
import { type LockedBag, lockBag, saveBag } from './cellar';
import { alreadyMade, refuse, type WriteResult } from './writes';

/**
 * Brews. What a write makes of the brew, its bag, its portion and its caffeine entry is worked out
 * in `brewWrites.ts` of `@dial/shared`; here the rows are locked, read and stored.
 *
 * Every write that changes a brew, from here or by deleting what one names, locks the bar first.
 * So they wait for each other, and none finds half of another. Then it locks the bags, whose
 * weights the cellar's own writes move too.
 */

type Write = Promise<WriteResult>;
type Plan = ReturnType<typeof planBrew> | ReturnType<typeof planBrewEdit>;

const brewIn = (barId: string, id: string) => and(eq(brewLogs.barId, barId), eq(brewLogs.id, id));

/** The rows that a brew is made of, once those it cannot do without are found. */
async function rowsOf(
  tx: Transaction,
  barId: string,
  {
    bagIds,
    brewerId,
    grinderId,
  }: { bagIds: readonly string[]; brewerId: string; grinderId?: string | null },
): Promise<BrewRows> {
  const cellars = new Map<string, LockedBag & { coffee: typeof coffees.$inferSelect }>();
  // In one order, so that no two writes each wait for the bag the other has.
  for (const id of [...new Set(bagIds)].sort()) {
    const locked = await lockBag(tx, barId, id);
    if (!locked) refuse(404, 'That bag is gone');
    const [coffee] = await tx
      .select()
      .from(coffees)
      .where(and(eq(coffees.barId, barId), eq(coffees.id, locked.bag.coffeeId)));
    cellars.set(id, { ...locked, coffee: coffee! });
  }
  const [brewer] = await tx
    .select()
    .from(brewers)
    .where(and(eq(brewers.barId, barId), eq(brewers.id, brewerId)));
  if (!brewer) refuse(404, 'That brewer is gone');
  const [grinder] = grinderId
    ? await tx
        .select()
        .from(grinders)
        .where(and(eq(grinders.barId, barId), eq(grinders.id, grinderId)))
    : [];
  return {
    cellar: (id) => cellars.get(id)!,
    coffee: (id) => [...cellars.values()].find(({ coffee }) => coffee.id === id)!.coffee,
    brewer: () => brewer,
    grinder: () => grinder,
  };
}

/** A portion that is gone is left out of the brew. One of another bag is a mistake. */
async function checkPortion(
  tx: Transaction,
  barId: string,
  portionId: string | null | undefined,
  { portions }: Pick<ReturnType<BrewRows['cellar']>, 'portions'>,
) {
  if (!portionId || portions.some(({ id }) => id === portionId)) return;
  const [other] = await tx
    .select({ id: freezeIntervals.id })
    .from(freezeIntervals)
    .where(and(eq(freezeIntervals.barId, barId), eq(freezeIntervals.id, portionId)));
  if (other) refuse(400, 'That portion is of another bag');
}

/** Stores what a write makes of the bags and portions, touching those that stay the same. */
async function saveCellars(tx: Transaction, barId: string, { bags, portions }: Plan) {
  for (const { id, ...changes } of bags) await saveBag(tx, { barId, id }, changes);
  for (const { id, weightGrams } of portions)
    await tx
      .update(freezeIntervals)
      .set({ weightGrams })
      .where(and(eq(freezeIntervals.barId, barId), eq(freezeIntervals.id, id)));
}

const asDate = (instant: string | null) => instant && new Date(instant);
const entryRow = ({ consumedAt, deletedAt, ...rest }: Plan['entry']) => ({
  ...rest,
  consumedAt: new Date(consumedAt),
  deletedAt: deletedAt === null ? null : new Date(deletedAt),
});
const changedRow = ({ brewedAt, deletedAt, ...rest }: BrewChanges) => ({
  ...rest,
  ...(brewedAt !== undefined && { brewedAt: new Date(brewedAt) }),
  ...(deletedAt !== undefined && { deletedAt: asDate(deletedAt) || null }),
});

export async function addBrew(
  tx: Transaction,
  { barId, userId }: { barId: string; userId: string },
  values: CreateBrew,
  now = new Date(),
): Write {
  const bar = await lockBar(tx, barId);
  const isLogged = async (id: string | null) =>
    id !== null &&
    (await tx.select({ id: brewLogs.id }).from(brewLogs).where(brewIn(barId, id))).length > 0;
  // Sent again: it has its weight. Asked before its bag, which it can have left since.
  if (await isLogged(values.id)) return alreadyMade(tx, brewLogs, brewIn(barId, values.id));
  const { bagId, brewerId, grinderId, freezeIntervalId } = values;
  const rows = await rowsOf(tx, barId, { bagIds: [bagId], brewerId, grinderId });
  await checkPortion(tx, barId, freezeIntervalId, rows.cellar(bagId));
  const previousBrewId = (await isLogged(values.previousBrewId)) ? values.previousBrewId : null;

  const plan = planBrew({ ...values, previousBrewId }, rows, { now, zone: bar!.timeZone });
  await saveCellars(tx, barId, plan);
  const { brew, entry, servings } = plan;
  await tx.insert(brewLogs).values({
    ...brew,
    barId,
    loggedBy: userId,
    brewedAt: new Date(brew.brewedAt),
    deletedAt: null,
  });
  const added = await tx
    .insert(caffeineEntries)
    .values({
      ...entryRow(entry),
      barId,
      id: brew.id,
      userId,
      source: 'brew',
      brewLogId: brew.id,
      servings,
    })
    .onConflictDoNothing()
    .returning({ id: caffeineEntries.id });
  // A brew without an entry of its own would be wrong for good.
  if (!added.length) refuse(409, 'A drink has the id of that brew');
  return 'written';
}

/** Edits, deletes or restores a brew. */
export async function editBrew(
  tx: Transaction,
  barId: string,
  id: string,
  sent: UpdateBrew,
  now = new Date(),
): Write {
  const bar = await lockBar(tx, barId);
  const [before] = await tx.select().from(brewLogs).where(brewIn(barId, id));
  if (!bar || !before) refuse(404, 'That brew is gone');
  const { bagId = before.bagId, brewerId = before.brewerId } = sent;
  const rows = await rowsOf(tx, barId, {
    bagIds: [before.bagId, bagId],
    brewerId,
    grinderId: sent.grinderId,
  });
  await checkPortion(tx, barId, sent.freezeIntervalId, rows.cellar(bagId));

  const plan = planBrewEdit(before, sent, rows, { now, zone: bar.timeZone });
  await saveCellars(tx, barId, plan);
  await tx.update(brewLogs).set(changedRow(plan.brew)).where(brewIn(barId, id));
  // Whoever logged it: the entry is theirs, whichever member of the bar edits the brew.
  await tx
    .update(caffeineEntries)
    .set(entryRow(plan.entry))
    .where(and(eq(caffeineEntries.barId, barId), eq(caffeineEntries.brewLogId, id)));
  return 'written';
}
