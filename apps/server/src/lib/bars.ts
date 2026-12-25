import { asc, eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import type { Db, Transaction } from '../db/client';
import { barMembers, bars } from '../db/schema';

/** Every account starts with a bar of its own, made in the account's transaction (ADR 0002). */
export async function createBar(tx: Transaction, userId: string, timeZone: string) {
  const id = uuidv7();
  await tx.insert(bars).values({ id, timeZone });
  await tx.insert(barMembers).values({ barId: id, userId });
}

/**
 * The bar a user belongs to. This is the only place a `barId` comes from: routes get it from
 * `requireBar`, and never from a request. An account has one; the oldest is taken so that a
 * second could not change the answer.
 */
export async function barOf(queryable: Db | Transaction, userId: string) {
  const [membership] = await queryable
    .select({ barId: barMembers.barId })
    .from(barMembers)
    .where(eq(barMembers.userId, userId))
    .orderBy(asc(barMembers.createdAt), asc(barMembers.barId))
    .limit(1);
  return membership?.barId ?? null;
}

/**
 * Makes writes to a bar that look at several of its rows wait for each other. Rows that refer to
 * the bar can still be added meanwhile. Undefined when the bar has just gone with its account.
 */
export async function lockBar(tx: Transaction, barId: string) {
  const [bar] = await tx
    .select({ timeZone: bars.timeZone })
    .from(bars)
    .where(eq(bars.id, barId))
    .for('no key update');
  return bar;
}
