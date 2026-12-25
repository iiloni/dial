import { z } from 'zod';
import { roundTo } from './engine/rounding';
import { type Mode, modeSchema, tempUnitSchema } from './lists';
import { timestampSchema } from './sync';
import { shortTextSchema } from './text';

/** One quick amount on the caffeine page. The id only tells the entries of one list apart. */
export const caffeinePresetSchema = z
  .object({
    id: shortTextSchema(40),
    label: shortTextSchema(60),
    caffeineMg: z.number().int().min(0).max(2000),
  })
  .strict();
export type CaffeinePreset = z.infer<typeof caffeinePresetSchema>;

/** How many presets a list holds. */
export const CAFFEINE_PRESETS_MAX = 12;

/** The whole list in display order: it is one field, so the last write wins for all of it. */
export const caffeinePresetsSchema = z
  .array(caffeinePresetSchema)
  .max(CAFFEINE_PRESETS_MAX)
  .refine(
    (presets) => new Set(presets.map(({ id }) => id)).size === presets.length,
    'Each preset needs its own id',
  );

/** What the caffeine page offers while `caffeinePresets` is null. The amounts are typical ones. */
export const DEFAULT_CAFFEINE_PRESETS: readonly CaffeinePreset[] = [
  { id: 'latte', label: 'Cafe Latte', caffeineMg: 126 },
  { id: 'drip', label: 'Drip Coffee', caffeineMg: 95 },
  { id: 'black-tea', label: 'Black Tea', caffeineMg: 47 },
  { id: 'green-tea', label: 'Green Tea', caffeineMg: 28 },
  { id: 'matcha', label: 'Matcha', caffeineMg: 70 },
  { id: 'energy', label: 'Energy Drink', caffeineMg: 80 },
  { id: 'soda', label: 'Soda', caffeineMg: 34 },
];

const fields = {
  /** Null, which only the server's default can be, means not chosen yet. */
  mode: modeSchema,
  /** For display only: temperatures are stored in °C. */
  tempUnit: tempUnitSchema,
  /** What a new bag starts with, as an ISO 4217 code. */
  currency: z.string().regex(/^[A-Z]{3}$/, 'Use a currency code such as USD'),
  caffeineDailyLimitMg: z.number().int().min(0).max(2000),
  caffeineHalfLifeHours: z
    .number()
    .overwrite((hours) => roundTo(hours, 1))
    .min(1)
    .max(24),
  /** `HH:MM`, read in the bar's zone. */
  bedtime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time such as 22:30'),
  bedtimeCutoffMg: z.number().int().min(0).max(1000),
  /** Null uses `DEFAULT_CAFFEINE_PRESETS`. */
  caffeinePresets: caffeinePresetsSchema.nullable(),
  sound: z.boolean(),
};
type UserSettingsFields = Omit<z.infer<z.ZodObject<typeof fields>>, 'mode'> & {
  mode: Mode | null;
};

/** What each field is while a user has no row, and what the server's columns start as. */
export const DEFAULT_USER_SETTINGS = {
  mode: null,
  tempUnit: 'c',
  currency: 'USD',
  caffeineDailyLimitMg: 400,
  caffeineHalfLifeHours: 5,
  bedtime: '22:30',
  bedtimeCutoffMg: 50,
  caffeinePresets: null,
  sound: true,
} as const satisfies UserSettingsFields;

/**
 * A user's own settings, one row each, as their devices hold it. Theme and other choices of a
 * device are not here. The limits are left to the write: a device reads whatever the server took.
 */
export const userSettingsSchema = z.object({
  /** Whose they are: the key. The server's. */
  userId: z.string().min(1),
  mode: modeSchema.nullable(),
  tempUnit: tempUnitSchema,
  currency: z.string(),
  caffeineDailyLimitMg: z.number(),
  caffeineHalfLifeHours: z.number(),
  bedtime: z.string(),
  bedtimeCutoffMg: z.number(),
  caffeinePresets: z
    .array(z.object({ id: z.string(), label: z.string(), caffeineMg: z.number() }))
    .nullable(),
  sound: z.boolean(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});
export type UserSettings = z.infer<typeof userSettingsSchema>;

/**
 * Only the fields that changed: the last write wins per field. The server knows whose they are,
 * and makes the row on the first write.
 */
export const updateUserSettingsSchema = z
  .object(fields)
  .partial()
  .strict()
  .refine((changes) => Object.keys(changes).length > 0, 'Nothing to change');
export type UpdateUserSettings = z.infer<typeof updateUserSettingsSchema>;
