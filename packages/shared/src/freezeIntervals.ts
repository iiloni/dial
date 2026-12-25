import { z } from 'zod';
import { gramsSchema, instantSchema, updateSchemaOf } from './fields';
import { idSchema, timestampSchema } from './sync';
import { optionalTextSchema } from './text';
import { MAX_WEIGHT_GRAMS } from './weights';

/** Beans from one bag that went into the freezer together: a frozen portion. */
export const freezeIntervalSchema = z.object({
  id: idSchema,
  bagId: idSchema,
  frozenAt: timestampSchema,
  /** Null while it is in the freezer: the portion is open. */
  thawedAt: timestampSchema.nullable(),
  /** What it holds, or held when it was thawed. */
  weightGrams: z.number(),
  /** The part of the counter it made up once it was thawed (`effectiveAge`). */
  thawShare: z.number().nullable(),
  note: z.string().nullable(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});
export type FreezeInterval = z.infer<typeof freezeIntervalSchema>;

const wantedGrams = gramsSchema(0.1, MAX_WEIGHT_GRAMS);

/** Freeze: some of what is on the counter, or everything without a weight. */
export const freezeSchema = z
  .object({
    id: idSchema,
    bagId: idSchema,
    frozenAt: instantSchema,
    weightGrams: wantedGrams.optional(),
    note: optionalTextSchema(500).default(null),
  })
  .strict();
export type Freeze = z.infer<typeof freezeSchema>;

/** Thaw some of an open portion, which makes a portion of its own of it. */
export const thawPartSchema = z
  .object({
    id: idSchema,
    splitFrom: idSchema,
    thawedAt: instantSchema,
    weightGrams: wantedGrams,
  })
  .strict();
export type ThawPart = z.infer<typeof thawPartSchema>;

export const createFreezeIntervalSchema = z.union([freezeSchema, thawPartSchema]);
export type CreateFreezeInterval = z.infer<typeof createFreezeIntervalSchema>;

/** The fields that are one field. */
export const FREEZE_INTERVAL_FIELD_GROUPS = [['frozenAt', 'thawedAt']] as const;

/**
 * Thaws an open portion with a `thawedAt`, and puts a thawed one back with null. Dates sent to
 * one that is already as they say only correct it.
 */
export const updateFreezeIntervalSchema = updateSchemaOf(
  {
    frozenAt: instantSchema,
    thawedAt: instantSchema.nullable(),
    note: optionalTextSchema(500),
  },
  FREEZE_INTERVAL_FIELD_GROUPS,
).refine(
  ({ frozenAt, thawedAt }) => !frozenAt || !thawedAt || thawedAt >= frozenAt,
  'It cannot be thawed before it was frozen',
);
export type UpdateFreezeInterval = z.infer<typeof updateFreezeIntervalSchema>;
