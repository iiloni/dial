import { and, eq, inArray, isNull, notInArray } from 'drizzle-orm';
import type { Transaction } from '../db/client';
import { brewLogs } from '../db/schema';
import { refuse } from './writes';

/**
 * What becomes of brews when something they name is deleted (docs/data-model.md). Call these with
 * the bar locked, as every write to a brew is.
 */

const NAMED = {
  bag: brewLogs.bagId,
  brewer: brewLogs.brewerId,
  grinder: brewLogs.grinderId,
  portion: brewLogs.freezeIntervalId,
};

const naming = (barId: string, what: keyof typeof NAMED, id: string) =>
  and(eq(brewLogs.barId, barId), eq(NAMED[what], id));

/** Refuses to delete what a brew that is not deleted was made with. */
export async function refuseWhileBrewed(
  tx: Transaction,
  barId: string,
  what: 'bag' | 'brewer' | 'grinder',
  id: string,
) {
  const [brew] = await tx
    .select({ id: brewLogs.id })
    .from(brewLogs)
    .where(and(naming(barId, what, id), isNull(brewLogs.deletedAt)))
    .limit(1);
  if (brew) refuse(409, `That ${what} still has brews`);
}

/** Takes a grinder or portion that goes out of the brews that name it. Their snapshots stay. */
export async function forgetInBrews(
  tx: Transaction,
  barId: string,
  what: 'grinder' | 'portion',
  id: string,
) {
  await tx
    .update(brewLogs)
    .set(what === 'grinder' ? { grinderId: null } : { freezeIntervalId: null })
    .where(naming(barId, what, id));
}

/**
 * Removes the brews of a bag or brewer that goes, for good and with their caffeine entries. All of
 * them are deleted ones (`refuseWhileBrewed`). A brew cloned from one of them then starts a session.
 */
export async function removeBrewsOf(
  tx: Transaction,
  barId: string,
  what: 'bag' | 'brewer',
  id: string,
) {
  const removed = tx
    .select({ id: brewLogs.id })
    .from(brewLogs)
    .where(naming(barId, what, id));
  await tx
    .update(brewLogs)
    .set({ previousBrewId: null })
    .where(
      and(
        eq(brewLogs.barId, barId),
        inArray(brewLogs.previousBrewId, removed),
        // Those that go themselves need no change first.
        notInArray(brewLogs.id, removed),
      ),
    );
  // Those that name each other go in one statement, which is when the reference is checked.
  await tx.delete(brewLogs).where(naming(barId, what, id));
}
