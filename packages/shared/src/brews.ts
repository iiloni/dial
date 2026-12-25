import { z } from 'zod';
import { guidedRecommendationSchema } from './engine/guided';
import { decimalSchema, gramsSchema, instantSchema, updateSchemaOf } from './fields';
import {
  type Archetype,
  archetypeSchema,
  type DrinkStyle,
  drinkStyleSchema,
  guidedStepSchema,
  tasteBucketSchema,
  temperatureModeSchema,
} from './lists';
import { idSchema, timestampSchema } from './sync';
import { optionalTextSchema, storableText } from './text';

/** The longest a brew or a steep takes: 72 hours. */
export const MAX_BREW_SECONDS = 259_200;

/** The part of a brew, or the number of drinks, that somebody had. */
export const servingsSchema = decimalSchema(0, 20, 2);

/**
 * Named values of the user's own, in their order. Null when none is left. A list, because an object
 * does not keep the order of names such as "1".
 */
const extractionParamsSchema = z
  .array(z.object({ name: z.string(), value: z.string() }).strict())
  .transform((params) => {
    const filled = params
      .map(({ name, value }) => ({
        name: storableText(name).trim(),
        value: storableText(value).trim(),
      }))
      .filter(({ name, value }) => name && value);
    return filled.length ? filled : null;
  })
  .refine((params) => (params ?? []).length <= 20, 'Use up to 20 values')
  .refine(
    (params) => (params ?? []).every(({ name, value }) => name.length <= 40 && value.length <= 200),
    'Use names of up to 40 characters, and values of up to 200',
  )
  .nullable();

const fields = {
  /** When the brew was done. */
  brewedAt: instantSchema,
  bagId: idSchema,
  /** Null for coffee that was bought ground. */
  grinderId: idSchema.nullable(),
  brewerId: idSchema,
  /** Ground straight from the freezer. With `freezeIntervalId`, one field. */
  groundFrozen: z.boolean(),
  freezeIntervalId: idSchema.nullable(),
  temperatureMode: temperatureModeSchema,
  /** With `drinkStyleCustom`, one field. */
  drinkStyle: drinkStyleSchema,
  drinkStyleCustom: optionalTextSchema(60),
  doseGrams: gramsSchema(0.1, 1000),
  grindSetting: decimalSchema(-9999, 9999, 2).nullable(),
  slowFed: z.boolean(),
  waterTempC: decimalSchema(0, 100, 1).nullable(),
  /** The liquid in the cup. */
  yieldGrams: gramsSchema(0, 5000).nullable(),
  waterWeightGrams: gramsSchema(0, 10_000).nullable(),
  iceWeightGrams: gramsSchema(0, 5000).nullable(),
  dilutionWaterGrams: gramsSchema(0, 10_000).nullable(),
  preInfusionSeconds: decimalSchema(0, 600, 1).nullable(),
  /** The whole time, with pre-infusion. */
  brewTimeSeconds: decimalSchema(0, MAX_BREW_SECONDS, 1).nullable(),
  /** Until release. */
  steepTimeSeconds: decimalSchema(0, MAX_BREW_SECONDS, 1).nullable(),
  pressureNote: optionalTextSchema(200),
  extractionParams: extractionParamsSchema,
  tasteBucket: tasteBucketSchema.nullable(),
  rating: z.number().int().min(1).max(5).nullable(),
  notes: optionalTextSchema(2000),
  /** The step an espresso was pulled at. */
  guidedStep: guidedStepSchema.nullable(),
  guidedRecommendation: guidedRecommendationSchema.nullable(),
  /** Null is not answered. */
  guidedAccepted: z.boolean().nullable(),
};

/** The fields that are one field. */
export const BREW_FIELD_GROUPS = [
  ['groundFrozen', 'freezeIntervalId'],
  ['drinkStyle', 'drinkStyleCustom'],
] as const;

type Checked = {
  groundFrozen?: boolean;
  freezeIntervalId?: string | null;
  drinkStyle?: DrinkStyle;
  drinkStyleCustom?: string | null;
};
const hasFrozenPortion = ({ groundFrozen, freezeIntervalId }: Checked) =>
  !freezeIntervalId || groundFrozen === true;
const frozenIssue = 'Only a brew that was ground frozen comes from a frozen portion';
const hasItsStyle = ({ drinkStyle, drinkStyleCustom }: Checked) =>
  !drinkStyleCustom || drinkStyle === 'custom';
const styleIssue = 'Only the custom drink style has a name of its own';

/** The drink style a new brew starts with (docs/spec.md, "Drink style"). */
export const firstDrinkStyle = (archetype: Archetype): DrinkStyle =>
  archetype === 'espresso' ? 'straight_espresso' : 'filter_black';

/** One brew. A fact: no write to another row changes what it says it was made with. */
export const brewLogSchema = z.object({
  id: idSchema,
  /** Null once that account is gone. */
  loggedBy: z.string().nullable(),
  brewedAt: timestampSchema,
  bagId: idSchema,
  coffeeId: idSchema,
  grinderId: idSchema.nullable(),
  brewerId: idSchema,
  archetype: archetypeSchema,
  /** The brew it was cloned from, which may be a deleted one. */
  previousBrewId: idSchema.nullable(),
  groundFrozen: z.boolean(),
  freezeIntervalId: idSchema.nullable(),
  /** What it really took from its bag, which can be less than the dose. 0 once deleted. */
  deductedGrams: z.number(),
  temperatureMode: temperatureModeSchema,
  drinkStyle: drinkStyleSchema,
  drinkStyleCustom: z.string().nullable(),
  doseGrams: z.number(),
  grindSetting: z.number().nullable(),
  slowFed: z.boolean(),
  waterTempC: z.number().nullable(),
  yieldGrams: z.number().nullable(),
  waterWeightGrams: z.number().nullable(),
  iceWeightGrams: z.number().nullable(),
  dilutionWaterGrams: z.number().nullable(),
  preInfusionSeconds: z.number().nullable(),
  brewTimeSeconds: z.number().nullable(),
  steepTimeSeconds: z.number().nullable(),
  pressureNote: z.string().nullable(),
  extractionParams: z.array(z.object({ name: z.string(), value: z.string() })).nullable(),
  tasteBucket: tasteBucketSchema.nullable(),
  rating: z.number().nullable(),
  notes: z.string().nullable(),
  guidedStep: guidedStepSchema.nullable(),
  guidedRecommendation: guidedRecommendationSchema.nullable(),
  guidedAccepted: z.boolean().nullable(),
  // What it was made with, as that was when it was logged ("Snapshots").
  snapshotCoffeeName: z.string(),
  snapshotRoaster: z.string().nullable(),
  snapshotGrinderName: z.string().nullable(),
  snapshotBrewerName: z.string(),
  /** Null for a bag without a roast date. */
  snapshotEffectiveAgeDays: z.number().nullable(),
  snapshotDaysSinceOpened: z.number().nullable(),
  /** Null for a bag without a price. */
  snapshotCostCents: z.number().nullable(),
  /** Of the whole brew, whoever drank it. */
  snapshotEstimatedCaffeineMg: z.number(),
  deletedAt: timestampSchema.nullable(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});
export type BrewLog = z.infer<typeof brewLogSchema>;

export const createBrewSchema = z
  .object({
    id: idSchema,
    brewedAt: fields.brewedAt,
    bagId: fields.bagId,
    grinderId: fields.grinderId.default(null),
    brewerId: fields.brewerId,
    /** The brew it was cloned from. It never changes. */
    previousBrewId: idSchema.nullable().default(null),
    groundFrozen: fields.groundFrozen.default(false),
    freezeIntervalId: fields.freezeIntervalId.default(null),
    temperatureMode: fields.temperatureMode.default('hot'),
    /** Left out, the first choice of the brewer's archetype. */
    drinkStyle: fields.drinkStyle.optional(),
    drinkStyleCustom: fields.drinkStyleCustom.default(null),
    doseGrams: fields.doseGrams,
    grindSetting: fields.grindSetting.default(null),
    slowFed: fields.slowFed.default(false),
    waterTempC: fields.waterTempC.default(null),
    yieldGrams: fields.yieldGrams.default(null),
    waterWeightGrams: fields.waterWeightGrams.default(null),
    iceWeightGrams: fields.iceWeightGrams.default(null),
    dilutionWaterGrams: fields.dilutionWaterGrams.default(null),
    preInfusionSeconds: fields.preInfusionSeconds.default(null),
    brewTimeSeconds: fields.brewTimeSeconds.default(null),
    steepTimeSeconds: fields.steepTimeSeconds.default(null),
    pressureNote: fields.pressureNote.default(null),
    extractionParams: fields.extractionParams.default(null),
    tasteBucket: fields.tasteBucket.default(null),
    rating: fields.rating.default(null),
    notes: fields.notes.default(null),
    guidedStep: fields.guidedStep.default(null),
    guidedRecommendation: fields.guidedRecommendation.default(null),
    guidedAccepted: fields.guidedAccepted.default(null),
    /** How much of it the user drank. It is kept on the brew's caffeine entry, not on the brew. */
    servings: servingsSchema.default(1),
  })
  .strict()
  .refine(hasFrozenPortion, frozenIssue)
  .refine(hasItsStyle, styleIssue);
export type CreateBrew = z.infer<typeof createBrewSchema>;

/** `deleted` deletes the brew, or brings it back. Nothing removes one for good but its bag or brewer. */
export const updateBrewSchema = updateSchemaOf(
  { ...fields, deleted: z.boolean() },
  BREW_FIELD_GROUPS,
)
  .refine(hasFrozenPortion, frozenIssue)
  .refine(hasItsStyle, styleIssue);
export type UpdateBrew = z.infer<typeof updateBrewSchema>;
