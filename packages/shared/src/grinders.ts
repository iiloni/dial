import { z } from 'zod';
import { fix6 } from './engine/rounding';
import type { GrinderScale } from './engine/scale';
import { decimalSchema, instantSchema, updateSchemaOf } from './fields';
import { type BurrEventType, burrEventTypeSchema, scaleDirectionSchema } from './lists';
import { idSchema, timestampSchema } from './sync';
import { optionalTextSchema, shortTextSchema } from './text';

const scale = decimalSchema(0, 9999, 2);
const grinderFields = {
  name: shortTextSchema(100),
  brand: optionalTextSchema(100),
  model: optionalTextSchema(100),
  burrNote: optionalTextSchema(200),
  scaleMin: scale,
  scaleMax: scale,
  scaleStep: decimalSchema(0.01, 9999, 2),
  scaleDirection: scaleDirectionSchema,
  defaultSlowFed: z.boolean(),
  isDefault: z.boolean(),
};

/** The fields that are one field, so that two devices' edits never make up a scale together. */
export const GRINDER_SCALE_FIELDS = [
  'scaleMin',
  'scaleMax',
  'scaleStep',
  'scaleDirection',
] as const satisfies readonly (keyof GrinderScale)[];

function isScale({ scaleMin, scaleMax, scaleStep }: Partial<GrinderScale>) {
  if (scaleMin === undefined || scaleMax === undefined || scaleStep === undefined) return true;
  return scaleMin < scaleMax && scaleStep <= fix6(scaleMax - scaleMin);
}
const scaleIssue = 'The scale must end above its start, with a step that fits in it';

/** A grinder as a device holds it. The limits are left to the write, as on every row. */
export const grinderSchema = z.object({
  id: idSchema,
  name: z.string(),
  brand: z.string().nullable(),
  model: z.string().nullable(),
  burrNote: z.string().nullable(),
  scaleMin: z.number(),
  scaleMax: z.number(),
  scaleStep: z.number(),
  scaleDirection: scaleDirectionSchema,
  defaultSlowFed: z.boolean(),
  isDefault: z.boolean(),
  archivedAt: timestampSchema.nullable(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});
export type Grinder = z.infer<typeof grinderSchema>;

export const createGrinderSchema = z
  .object({
    ...grinderFields,
    id: idSchema,
    brand: grinderFields.brand.default(null),
    model: grinderFields.model.default(null),
    burrNote: grinderFields.burrNote.default(null),
    scaleDirection: scaleDirectionSchema.default('lower_is_finer'),
    defaultSlowFed: z.boolean().default(false),
    isDefault: z.boolean().default(false),
  })
  .strict()
  .refine(isScale, scaleIssue);
export type CreateGrinder = z.infer<typeof createGrinderSchema>;

export const updateGrinderSchema = updateSchemaOf({ ...grinderFields, archived: z.boolean() }, [
  GRINDER_SCALE_FIELDS,
]).refine(isScale, scaleIssue);
export type UpdateGrinder = z.infer<typeof updateGrinderSchema>;

type Archivable = { id: string; archivedAt: string | null; createdAt: string };

/** The marked one that is not archived, else the oldest that is not archived, else none. */
export function pickDefault<T extends Archivable>(
  rows: readonly T[],
  isMarked: (row: T) => boolean,
) {
  const usable = rows
    .filter((row) => row.archivedAt === null)
    .sort((a, b) => (a.createdAt + a.id < b.createdAt + b.id ? -1 : 1));
  return usable.find(isMarked) ?? usable[0] ?? null;
}

/** The grinder a new brew starts with. */
export const defaultGrinder = <T extends Archivable & Pick<Grinder, 'isDefault'>>(
  grinders: readonly T[],
) => pickDefault(grinders, ({ isDefault }) => isDefault);

// The Burr & Zero Log.

const burrZeroEventFields = {
  occurredAt: instantSchema,
  /** How much higher the same grind reads from then on. Null when nobody measured it. */
  zeroOffsetDelta: decimalSchema(-9999, 9999, 2).nullable(),
  burrLabel: optionalTextSchema(100),
  note: optionalTextSchema(500),
};

/** Whether an event of this type can have these values. Each type has a field the other lacks. */
export function suitsBurrEvent(
  eventType: BurrEventType,
  values: { zeroOffsetDelta?: number | null; burrLabel?: string | null },
) {
  const foreign = eventType === 'swap_burrs' ? values.zeroOffsetDelta : values.burrLabel;
  return foreign === undefined || foreign === null;
}

/** One event in a grinder's history. It changes no brew: readings are translated when read. */
export const burrZeroEventSchema = z.object({
  id: idSchema,
  grinderId: idSchema,
  eventType: burrEventTypeSchema,
  occurredAt: timestampSchema,
  zeroOffsetDelta: z.number().nullable(),
  burrLabel: z.string().nullable(),
  note: z.string().nullable(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});
export type BurrZeroEvent = z.infer<typeof burrZeroEventSchema>;

export const createBurrZeroEventSchema = z
  .object({
    id: idSchema,
    grinderId: idSchema,
    eventType: burrEventTypeSchema,
    occurredAt: burrZeroEventFields.occurredAt,
    zeroOffsetDelta: burrZeroEventFields.zeroOffsetDelta.default(null),
    burrLabel: burrZeroEventFields.burrLabel.default(null),
    note: burrZeroEventFields.note.default(null),
  })
  .strict()
  .refine((event) => suitsBurrEvent(event.eventType, event), 'That field is for the other type');
export type CreateBurrZeroEvent = z.infer<typeof createBurrZeroEventSchema>;

/** The server also checks that the fields suit the event it has (`suitsBurrEvent`). */
export const updateBurrZeroEventSchema = updateSchemaOf(burrZeroEventFields);
export type UpdateBurrZeroEvent = z.infer<typeof updateBurrZeroEventSchema>;
