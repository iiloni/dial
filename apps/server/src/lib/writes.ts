import { idSchema, type TxidResponse } from '@dial/shared';
import { zValidator } from '@hono/zod-validator';
import { type SQL, type SQLWrapper, sql } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import type { Context } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import { db, type Transaction } from '../db/client';
import { currentTxid } from './txid';

// What the write routes share. docs/data-model.md, "Answers", says what each write answers.

/** The row a PATCH or DELETE names. */
export const idParam = zValidator('param', z.object({ id: idSchema }));

/**
 * Refuses a write from anywhere inside it, which undoes it. The text is for the user: the outbox
 * drops the change and shows it.
 */
export function refuse(status: 400 | 404 | 409, message: string): never {
  throw new HTTPException(status, { message });
}

/** Answers a `refuse`. */
export function answerRefusal(error: Error, c: Context) {
  if (error instanceof HTTPException) return c.json({ error: error.message }, error.status);
  throw error;
}

/**
 * What a write did. Those that changed nothing are a create of what is there (`alreadyMade`), a
 * delete of what is `gone`, and a create that adds `nothing` and never did.
 */
export type WriteResult = 'written' | 'gone' | 'nothing' | { madeBy: number };

/** Runs a write in a transaction, and answers its txid, or null when it changed nothing. */
export async function runWrite(
  write: (tx: Transaction) => Promise<WriteResult>,
): Promise<TxidResponse> {
  return db.transaction(async (tx) => {
    const result = await write(tx);
    if (result === 'written') return { txid: await currentTxid(tx) };
    if (result === 'nothing') return { txid: null };
    return { txid: null, appliedTxid: result === 'gone' ? await currentTxid(tx) : result.madeBy };
  });
}

/**
 * The result of a create that finds its row there, or `nothing` when `where` has no such row. The
 * transaction is the last that wrote the row (`xmin`): the one that made it, or a later one, which
 * the row's shape has too, since every write changes `updated_at`. A row written in a savepoint
 * would name one that never streams, so nest no `tx.transaction` around a write to a synced table.
 */
export async function alreadyMade(
  tx: Transaction,
  table: PgTable,
  where: SQL | undefined,
): Promise<WriteResult> {
  const [row] = await tx
    .select({ madeBy: sql<number>`${table}.xmin::text`.mapWith(Number) })
    .from(table)
    .where(where);
  return row ?? 'nothing';
}

/** The status of a create's answer. */
export const createStatus = ({ txid }: TxidResponse) => (txid === null ? 200 : 201);

/** `archived` as `archivedAt` has it, or `deleted`. Set again, it keeps its first time. */
export function archivedAt(archived: boolean | undefined, column: SQLWrapper) {
  if (archived === undefined) return undefined;
  return archived ? sql`coalesce(${column}, now())` : null;
}

/** An instant a device sent, at most the server's now: a device's clock can be ahead. */
export const notAfter = (now: Date, instant: string) =>
  new Date(Math.min(now.getTime(), Date.parse(instant)));
