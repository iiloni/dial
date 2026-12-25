import { z } from 'zod';
import { currencySchema, dateSchema, gramsSchema, updateSchemaOf } from './fields';
import { bagStatusSchema } from './lists';
import { idSchema, timestampSchema } from './sync';
import { optionalTextSchema } from './text';
import { MAX_WEIGHT_GRAMS } from './weights';

const fields = {
  roastDate: dateSchema.nullable(),
  purchaseDate: dateSchema.nullable(),
  openedDate: dateSchema.nullable(),
  initialWeightGrams: gramsSchema(1, MAX_WEIGHT_GRAMS),
  /** What is on the counter. The portions in the freezer have their own weights. */
  remainingWeightGrams: gramsSchema(0, MAX_WEIGHT_GRAMS),
  /** In the currency's minor unit. */
  priceCents: z.number().int().min(0).max(100_000_000).nullable(),
  currency: currencySchema,
  notes: optionalTextSchema(5000),
};

/** The fields that are one field. */
export const BAG_FIELD_GROUPS = [['priceCents', 'currency']] as const;

/** One physical bag of a coffee. */
export const bagSchema = z.object({
  id: idSchema,
  coffeeId: idSchema,
  roastDate: z.string().nullable(),
  purchaseDate: z.string().nullable(),
  openedDate: z.string().nullable(),
  initialWeightGrams: z.number(),
  remainingWeightGrams: z.number(),
  priceCents: z.number().nullable(),
  currency: z.string(),
  /** Always what `bagStatus` makes of the rest. No write sends it. */
  status: bagStatusSchema,
  finishedAt: timestampSchema.nullable(),
  notes: z.string().nullable(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});
export type Bag = z.infer<typeof bagSchema>;

export const createBagSchema = z
  .object({
    id: idSchema,
    coffeeId: idSchema,
    roastDate: fields.roastDate.default(null),
    purchaseDate: fields.purchaseDate.default(null),
    openedDate: fields.openedDate.default(null),
    initialWeightGrams: fields.initialWeightGrams,
    /** Left out, everything the bag came with. */
    remainingWeightGrams: fields.remainingWeightGrams.optional(),
    priceCents: fields.priceCents.default(null),
    currency: fields.currency,
    notes: fields.notes.default(null),
  })
  .strict();
export type CreateBag = z.infer<typeof createBagSchema>;

export const updateBagSchema = updateSchemaOf(
  { ...fields, finished: z.boolean() },
  BAG_FIELD_GROUPS,
);
export type UpdateBag = z.infer<typeof updateBagSchema>;
