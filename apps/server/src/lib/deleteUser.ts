import { and, eq, inArray, notExists } from 'drizzle-orm';
import type { Transaction } from '../db/client';
import { barMembers, bars, user } from '../db/schema';

/**
 * Deletes an account with its bar and everything in it, for an admin or for its own user. False
 * when it is gone already. Call it after `lockAdminMutation`, like every change to who there is.
 */
export async function deleteUser(tx: Transaction, id: string) {
  const memberships = async () =>
    (
      await tx
        .select({ id: barMembers.barId })
        .from(barMembers)
        .where(eq(barMembers.userId, id))
        .orderBy(barMembers.barId)
    ).map((row) => row.id);
  // The bars, then the user: a write to a bar holds it before its rows refer to the user.
  const lockBars = async (barIds: string[]) => {
    if (barIds.length === 0) return;
    await tx
      .select({ id: bars.id })
      .from(bars)
      .where(inArray(bars.id, barIds))
      .orderBy(bars.id)
      .for('update');
  };
  const first = await memberships();
  await lockBars(first);
  // Block new memberships for this user while their bars go.
  const [target] = await tx.select({ id: user.id }).from(user).where(eq(user.id, id)).for('update');
  if (!target) return false;
  const memberOf = await memberships();
  // Only a membership made in between, which nothing makes yet, is held out of order.
  await lockBars(memberOf.filter((barId) => !first.includes(barId)));
  await tx.delete(user).where(eq(user.id, id));
  if (memberOf.length) {
    // Their bar goes with everything in it. One somebody else belongs to would stay.
    await tx
      .delete(bars)
      .where(
        and(
          inArray(bars.id, memberOf),
          notExists(tx.select().from(barMembers).where(eq(barMembers.barId, bars.id))),
        ),
      );
  }
  return true;
}
