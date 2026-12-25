import { z } from 'zod';
import { servingsSchema } from './brews';
import { instantSchema, updateSchemaOf } from './fields';
import { caffeineSourceSchema } from './lists';
import { idSchema, timestampSchema } from './sync';
import { shortTextSchema } from './text';

const fields = {
  consumedAt: instantSchema,
  label: shortTextSchema(60),
  /** Of one serving. */
  caffeineMg: z.number().int().min(0).max(2000),
  servings: servingsSchema,
};

/**
 * One thing a user drank: a brew, or something from outside. It counts for `caffeineMg` times
 * `servings`, and only that user ever gets it.
 */
export const caffeineEntrySchema = z.object({
  /** The brew's own id, for one. */
  id: idSchema,
  userId: z.string(),
  source: caffeineSourceSchema,
  brewLogId: idSchema.nullable(),
  consumedAt: timestampSchema,
  label: z.string(),
  /** Of one serving, which for a brew is all of it, so it can be above what a write may send. */
  caffeineMg: z.number(),
  servings: z.number(),
  deletedAt: timestampSchema.nullable(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});
export type CaffeineEntry = z.infer<typeof caffeineEntrySchema>;

/** A drink from outside. A brew's entry is made with the brew. */
export const createCaffeineEntrySchema = z
  .object({
    id: idSchema,
    source: caffeineSourceSchema.exclude(['brew']),
    consumedAt: fields.consumedAt,
    label: fields.label,
    caffeineMg: fields.caffeineMg,
    servings: fields.servings.default(1),
  })
  .strict();
export type CreateCaffeineEntry = z.infer<typeof createCaffeineEntrySchema>;

/** The server also checks that a brew's entry is only asked for what it can change (`suitsEntry`). */
export const updateCaffeineEntrySchema = updateSchemaOf({ ...fields, deleted: z.boolean() });
export type UpdateCaffeineEntry = z.infer<typeof updateCaffeineEntrySchema>;

/** Whether an entry can change like this. Of a brew's, all but the servings follows the brew. */
export const suitsEntry = (
  { source }: Pick<CaffeineEntry, 'source'>,
  changes: UpdateCaffeineEntry,
) => source !== 'brew' || Object.keys(changes).every((field) => field === 'servings');
