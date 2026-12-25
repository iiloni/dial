import type { z } from 'zod';

/** What an operation that adds a row is given: what its create takes, but for the id. */
export type New<TSchema extends z.ZodType> = Omit<z.input<TSchema>, 'id'>;

/** The server's times arrive with the row; these are the device's for the time being. */
export function newRow() {
  const now = new Date().toISOString();
  return { createdAt: now, updatedAt: now };
}
