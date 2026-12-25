import {
  GRINDER_SCALE_FIELDS,
  type Grinder,
  type ScaleDirection,
  updateGrinderSchema,
} from '@dial/shared';
import { fix6 } from '@dial/shared/engine/rounding';
import type { GrinderScale } from '@dial/shared/engine/scale';
import { changedValues } from '@/lib/changedValues';

/** What the form of a grinder holds while it is filled in. */
export type GrinderDraft = {
  name: string;
  brand: string;
  model: string;
  burrNote: string;
  scaleMin: number;
  scaleMax: number;
  scaleStep: number;
  scaleDirection: ScaleDirection;
  defaultSlowFed: boolean;
};

/** The scale that docs/data-model.md, "Grinder", has the form start at. */
export const newGrinderDraft = (): GrinderDraft => ({
  name: '',
  brand: '',
  model: '',
  burrNote: '',
  scaleMin: 0,
  scaleMax: 40,
  scaleStep: 1,
  scaleDirection: 'lower_is_finer',
  defaultSlowFed: false,
});

export const grinderDraftOf = (grinder: Grinder): GrinderDraft => ({
  name: grinder.name,
  brand: grinder.brand ?? '',
  model: grinder.model ?? '',
  burrNote: grinder.burrNote ?? '',
  scaleMin: grinder.scaleMin,
  scaleMax: grinder.scaleMax,
  scaleStep: grinder.scaleStep,
  scaleDirection: grinder.scaleDirection,
  defaultSlowFed: grinder.defaultSlowFed,
});

/** What is wrong with a scale, if anything. The server refuses the same. */
export function scaleErrors({
  scaleMin,
  scaleMax,
  scaleStep,
}: Omit<GrinderScale, 'scaleDirection'>) {
  if (scaleMax <= scaleMin) return { scaleMax: 'The highest has to be above the lowest.' };
  if (scaleStep > fix6(scaleMax - scaleMin))
    return { scaleStep: 'One step is more than the whole scale.' };
  return {};
}

export function grinderErrors(draft: GrinderDraft): {
  name?: string;
  scaleMax?: string;
  scaleStep?: string;
} {
  return {
    ...(draft.name.trim() === '' && { name: 'Give the grinder a name.' }),
    ...scaleErrors(draft),
  };
}
export type GrinderErrors = ReturnType<typeof grinderErrors>;

/** The fields of a draft without errors. */
export const grinderValues = (draft: GrinderDraft) => ({
  ...draft,
  name: draft.name.trim(),
  brand: draft.brand.trim() || null,
  model: draft.model.trim() || null,
  burrNote: draft.burrNote.trim() || null,
});

/** What a draft changes of the grinder it was made from, or null for nothing. */
export const grinderChanges = (draft: GrinderDraft, grinder: Grinder) =>
  changedValues(updateGrinderSchema.parse(grinderValues(draft)), grinder, [GRINDER_SCALE_FIELDS]);
