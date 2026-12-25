import { z } from 'zod';
import { decimalSchema, gramsSchema, updateSchemaOf } from './fields';
import { archetypeSchema } from './lists';
import { idSchema, timestampSchema } from './sync';
import { shortTextSchema } from './text';

const fields = {
  name: shortTextSchema(100),
  defaultBasketGrams: gramsSchema(1, 200).nullable(),
  defaultWaterTempC: decimalSchema(0, 100, 1).nullable(),
  /** Grams of yield (espresso) or water per gram of coffee. */
  defaultTargetRatio: decimalSchema(0.5, 50, 2).nullable(),
  /** Null uses the archetype's. */
  extractionFactorOverride: decimalSchema(0.1, 1, 2).nullable(),
  isDefaultForArchetype: z.boolean(),
};

export const brewerSchema = z.object({
  id: idSchema,
  name: z.string(),
  archetype: archetypeSchema,
  defaultBasketGrams: z.number().nullable(),
  defaultWaterTempC: z.number().nullable(),
  defaultTargetRatio: z.number().nullable(),
  extractionFactorOverride: z.number().nullable(),
  isDefaultForArchetype: z.boolean(),
  archivedAt: timestampSchema.nullable(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});
export type Brewer = z.infer<typeof brewerSchema>;

export const createBrewerSchema = z
  .object({
    id: idSchema,
    name: fields.name,
    archetype: archetypeSchema,
    defaultBasketGrams: fields.defaultBasketGrams.default(null),
    defaultWaterTempC: fields.defaultWaterTempC.default(null),
    defaultTargetRatio: fields.defaultTargetRatio.default(null),
    extractionFactorOverride: fields.extractionFactorOverride.default(null),
    isDefaultForArchetype: z.boolean().default(false),
  })
  .strict();
export type CreateBrewer = z.infer<typeof createBrewerSchema>;

/** Without the archetype, which decides what a brewer's past brews mean. */
export const updateBrewerSchema = updateSchemaOf({ ...fields, archived: z.boolean() });
export type UpdateBrewer = z.infer<typeof updateBrewerSchema>;
