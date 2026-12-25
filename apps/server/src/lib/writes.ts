import { idSchema, type TxidResponse } from '@dial/shared';
import { zValidator } from '@hono/zod-validator';
import { type SQLWrapper, sql } from 'drizzle-orm';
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
 * Runs a write in a transaction, and answers its txid, or null when it says that it changed
 * nothing: a create that adds nothing, or a delete that finds nothing.
 */
export async function runWrite(
  write: (tx: Transaction) => Promise<'written' | 'nothing'>,
): Promise<TxidResponse> {
  return db.transaction(async (tx) => ({
    txid: (await write(tx)) === 'written' ? await currentTxid(tx) : null,
  }));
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
