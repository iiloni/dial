import { z } from 'zod';
import { decimalSchema, updateSchemaOf } from './fields';
import { type CaffeineClass, caffeineClassSchema, processSchema, roastLevelSchema } from './lists';
import { idSchema, timestampSchema } from './sync';
import { optionalTextSchema, shortTextSchema, textListSchema } from './text';

const peakDays = z.number().int().min(0).max(365).nullable();
const fields = {
  name: shortTextSchema(200),
  roaster: optionalTextSchema(100),
  origins: textListSchema(10, 80),
  varietals: textListSchema(10, 80),
  /** Null is not known, as for the roast level. */
  process: processSchema.nullable(),
  processNote: optionalTextSchema(200),
  roastLevel: roastLevelSchema.nullable(),
  caffeineClass: caffeineClassSchema,
  /** Caffeine per gram of coffee, for the class `custom` alone. */
  customCaffeineFraction: decimalSchema(0, 0.1, 4).nullable(),
  tastingNotes: textListSchema(20, 40),
  /** Null uses the roast level's. */
  peakStartDays: peakDays,
  peakEndDays: peakDays,
  notes: optionalTextSchema(5000),
};

/** The fields that are one field. */
export const COFFEE_FIELD_GROUPS = [
  ['caffeineClass', 'customCaffeineFraction'],
  ['peakStartDays', 'peakEndDays'],
] as const;

type Checked = {
  caffeineClass?: CaffeineClass;
  customCaffeineFraction?: number | null;
  peakStartDays?: number | null;
  peakEndDays?: number | null;
};

function hasItsFraction({ caffeineClass, customCaffeineFraction }: Checked) {
  if (caffeineClass === undefined || customCaffeineFraction === undefined) return true;
  return (caffeineClass === 'custom') === (customCaffeineFraction !== null);
}
const fractionIssue = 'A custom caffeine class, and no other, needs its fraction';

function isPeak({ peakStartDays, peakEndDays }: Checked) {
  if (peakStartDays === undefined || peakEndDays === undefined) return true;
  if (peakStartDays === null || peakEndDays === null) return peakStartDays === peakEndDays;
  return peakStartDays < peakEndDays;
}
const peakIssue = 'The peak needs a first day and a later last one, or neither';

/** What was bought, apart from any one bag of it. */
export const coffeeSchema = z.object({
  id: idSchema,
  name: z.string(),
  roaster: z.string().nullable(),
  origins: z.array(z.string()),
  varietals: z.array(z.string()),
  process: processSchema.nullable(),
  processNote: z.string().nullable(),
  roastLevel: roastLevelSchema.nullable(),
  caffeineClass: caffeineClassSchema,
  customCaffeineFraction: z.number().nullable(),
  tastingNotes: z.array(z.string()),
  peakStartDays: z.number().nullable(),
  peakEndDays: z.number().nullable(),
  notes: z.string().nullable(),
  archivedAt: timestampSchema.nullable(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});
export type Coffee = z.infer<typeof coffeeSchema>;

export const createCoffeeSchema = z
  .object({
    id: idSchema,
    name: fields.name,
    roaster: fields.roaster.default(null),
    origins: fields.origins.default([]),
    varietals: fields.varietals.default([]),
    process: fields.process.default(null),
    processNote: fields.processNote.default(null),
    roastLevel: fields.roastLevel.default(null),
    caffeineClass: fields.caffeineClass.default('arabica'),
    customCaffeineFraction: fields.customCaffeineFraction.default(null),
    tastingNotes: fields.tastingNotes.default([]),
    peakStartDays: fields.peakStartDays.default(null),
    peakEndDays: fields.peakEndDays.default(null),
    notes: fields.notes.default(null),
  })
  .strict()
  .refine(hasItsFraction, fractionIssue)
  .refine(isPeak, peakIssue);
export type CreateCoffee = z.infer<typeof createCoffeeSchema>;

export const updateCoffeeSchema = updateSchemaOf(
  { ...fields, archived: z.boolean() },
  COFFEE_FIELD_GROUPS,
)
  .refine(hasItsFraction, fractionIssue)
  .refine(isPeak, peakIssue);
export type UpdateCoffee = z.infer<typeof updateCoffeeSchema>;
