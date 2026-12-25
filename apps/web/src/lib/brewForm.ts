import {
  type Archetype,
  archetypeSchema,
  type BrewLog,
  brewLogSchema,
  type DrinkStyle,
  firstDrinkStyle,
  type Grinder,
  type GuidedField,
  guidedFieldSchema,
  type TemperatureMode,
} from '@dial/shared';
import type { NextBrew } from '@dial/shared/engine/nextBrew';
import type { GrindPrediction } from '@dial/shared/engine/predictor';
import { fix6, roundTo } from '@dial/shared/engine/rounding';
import { z } from 'zod';
import type { TimedFields } from './brewClock';
import { type BrewSearch, brewSearchSchema } from './brewSearch';

/**
 * What the brew logger holds, and what each control does to it (docs/spec.md, "Brew logger"). It
 * touches nothing: `lib/brewDraft.ts` keeps it on the device.
 */

const valuesSchema = brewLogSchema
  .pick({
    bagId: true,
    brewerId: true,
    grinderId: true,
    previousBrewId: true,
    groundFrozen: true,
    freezeIntervalId: true,
    temperatureMode: true,
    drinkStyle: true,
    drinkStyleCustom: true,
    doseGrams: true,
    grindSetting: true,
    slowFed: true,
    waterTempC: true,
    yieldGrams: true,
    waterWeightGrams: true,
    iceWeightGrams: true,
    dilutionWaterGrams: true,
    preInfusionSeconds: true,
    brewTimeSeconds: true,
    steepTimeSeconds: true,
    pressureNote: true,
    extractionParams: true,
    rating: true,
    notes: true,
    guidedStep: true,
  })
  .extend({
    /** Of its caffeine entry. */
    servings: z.number(),
    /** Set only where a saved brew is edited: a new one takes the timer's or the time of Save. */
    brewedAt: z.string().nullable(),
  });
export type BrewFormValues = z.infer<typeof valuesSchema>;

export const brewDraftSchema = z.object({
  /** The id its brew will have, so that two Saves of one draft are one brew. */
  id: z.string(),
  /** The address of the logger that leads back to it. */
  brew: brewSearchSchema,
  archetype: archetypeSchema,
  /** What it was filled in with. A new brew keeps it as it was: the coffee is ground by then. */
  filled: valuesSchema,
  /** What the user or the timer set. Only this goes along to another bag or brewer. */
  typed: valuesSchema.partial(),
  /** What a predicted grind is based on. */
  basis: z.string().nullable(),
  burrsSwapped: z.boolean(),
  /** What the last shot's accepted change filled in. */
  recommended: guidedFieldSchema.nullable(),
  /** The times of the brew it was cloned from, which are shown beside the empty fields. */
  last: z.object({
    brewTimeSeconds: z.number().nullable(),
    preInfusionSeconds: z.number().nullable(),
  }),
  /** The stretch of the timer (`run`) during which the whole time was set by hand. */
  timedByHand: z.number().nullable(),
});
export type BrewDraft = z.infer<typeof brewDraftSchema>;

/** The fields that depend on the archetype. The others are the same for every brew. */
export type BrewField =
  | 'doseGrams'
  | 'grindSetting'
  | 'yieldGrams'
  | 'waterWeightGrams'
  | 'iceWeightGrams'
  | 'waterTempC'
  | 'brewTimeSeconds'
  | 'preInfusionSeconds'
  | 'steepTimeSeconds'
  | 'dilutionWaterGrams'
  | 'pressureNote'
  | 'extractionParams';

/** In the order they are shown. Guided shows `more` behind More. */
const FIELDS: Record<Archetype, { essential: BrewField[]; more: BrewField[] }> = {
  espresso: {
    essential: ['doseGrams', 'grindSetting', 'yieldGrams', 'brewTimeSeconds'],
    more: ['preInfusionSeconds', 'waterTempC', 'pressureNote'],
  },
  pour_over: {
    essential: [
      'doseGrams',
      'grindSetting',
      'waterWeightGrams',
      'iceWeightGrams',
      'waterTempC',
      'brewTimeSeconds',
    ],
    more: [],
  },
  immersion: {
    essential: ['doseGrams', 'grindSetting', 'waterWeightGrams', 'waterTempC', 'steepTimeSeconds'],
    more: ['brewTimeSeconds', 'dilutionWaterGrams'],
  },
  stovetop: {
    essential: ['doseGrams', 'grindSetting', 'waterWeightGrams', 'brewTimeSeconds'],
    more: ['waterTempC'],
  },
  custom: {
    essential: [
      'doseGrams',
      'grindSetting',
      'yieldGrams',
      'waterWeightGrams',
      'iceWeightGrams',
      'waterTempC',
      'steepTimeSeconds',
      'brewTimeSeconds',
      'preInfusionSeconds',
      'dilutionWaterGrams',
      'pressureNote',
      'extractionParams',
    ],
    more: [],
  },
};

const ALL_FIELDS = new Set<string>(FIELDS.custom.essential);
const hasField = (archetype: Archetype, field: string) =>
  !ALL_FIELDS.has(field) ||
  [...FIELDS[archetype].essential, ...FIELDS[archetype].more].some((own) => own === field);

/** The fields to show, without those that say nothing for this brew. */
export function fieldsOf(archetype: Archetype, { temperatureMode, grinderId }: BrewFormValues) {
  const isShown = (field: BrewField) =>
    (field !== 'iceWeightGrams' || temperatureMode === 'iced') &&
    (field !== 'grindSetting' || grinderId !== null);
  const { essential, more } = FIELDS[archetype];
  return { essential: essential.filter(isShown), more: more.filter(isShown) };
}

/**
 * What the user set of the fields this archetype has. The rest waits: with the first brewer picked
 * again it is back, and nobody sees a yield saved that they typed for another machine.
 */
export const typedOf = ({ archetype, typed }: BrewDraft) =>
  Object.fromEntries(
    Object.entries(typed).filter(([field]) => hasField(archetype, field)),
  ) as Partial<BrewFormValues>;

/**
 * The brew as the logger shows it, and as Save stores it. What another choice rules out is worked out
 * here and not written over what was set, so that going back to the first choice has it again.
 */
export function valuesOf(draft: BrewDraft): BrewFormValues {
  const values = { ...draft.filled, ...typedOf(draft) };
  if (draft.brew.edit) {
    // A saved brew keeps what it has until something that rules it out is changed.
    const { temperatureMode, drinkStyle, brewerId } = draft.typed;
    if ((temperatureMode ?? drinkStyle ?? brewerId) === undefined) return values;
  } else if (values.temperatureMode === 'hot') values.iceWeightGrams = null;
  const offered = offeredStyle(values.drinkStyle, draft.archetype, values.temperatureMode);
  return offered === values.drinkStyle
    ? values
    : { ...values, drinkStyle: offered, drinkStyleCustom: null };
}

export const isTyped = (draft: BrewDraft, field: keyof BrewFormValues) =>
  draft.typed[field] !== undefined;

/** Whether leaving it would lose anything. */
export const hasTyped = ({ typed }: BrewDraft) => Object.keys(typed).length > 0;

export const typeInto = (draft: BrewDraft, changes: Partial<BrewFormValues>): BrewDraft => ({
  ...draft,
  typed: { ...draft.typed, ...changes },
});

function without(draft: BrewDraft, ...fields: (keyof BrewFormValues)[]): BrewDraft {
  const typed = { ...draft.typed };
  for (const field of fields) delete typed[field];
  return { ...draft, typed };
}

/** What the timer has settled. Null takes back what it had filled in. */
export function timeInto(draft: BrewDraft, times: TimedFields): BrewDraft {
  let next = 'brewTimeSeconds' in times ? { ...draft, timedByHand: null } : draft;
  for (const [field, seconds] of Object.entries(times) as [keyof TimedFields, number | null][])
    next = seconds === null ? without(next, field) : typeInto(next, { [field]: seconds });
  return next;
}

/** A new brew as `nextBrew` fills it in. */
export function draftOf(
  { values, prediction, burrsSwapped, recommended, clonedFrom }: NextBrew,
  { id, brew, archetype }: { id: string; brew: BrewSearch; archetype: Archetype },
): BrewDraft {
  const {
    tasteBucket: _,
    guidedRecommendation: __,
    guidedAccepted: ___,
    drinkStyle = firstDrinkStyle(archetype),
    ...rest
  } = values;
  return {
    id,
    brew,
    archetype,
    filled: { ...rest, drinkStyle, servings: 1, brewedAt: null },
    typed: {},
    basis: prediction?.basisLabel ?? null,
    burrsSwapped,
    recommended,
    last: {
      brewTimeSeconds: clonedFrom?.brewTimeSeconds ?? null,
      preInfusionSeconds: clonedFrom?.preInfusionSeconds ?? null,
    },
    timedByHand: null,
  };
}

/** A saved brew, to edit. */
export function draftOfBrew(brew: BrewLog, servings: number): BrewDraft {
  return {
    id: brew.id,
    brew: { edit: brew.id },
    archetype: brew.archetype,
    filled: valuesSchema.parse({ ...brew, servings }),
    typed: {},
    basis: null,
    burrsSwapped: false,
    recommended: null,
    last: { brewTimeSeconds: null, preInfusionSeconds: null },
    timedByHand: null,
  };
}

// Drink style.

const EVERY_STYLE: readonly DrinkStyle[] = [
  'straight_espresso',
  'americano',
  'cortado',
  'flat_white',
  'cappuccino',
  'latte',
  'filter_black',
  'cold_brew',
  'custom',
];
const STYLES: Record<Archetype, Record<TemperatureMode, readonly DrinkStyle[]>> = {
  espresso: {
    hot: [
      'straight_espresso',
      'americano',
      'cortado',
      'flat_white',
      'cappuccino',
      'latte',
      'custom',
    ],
    iced: ['straight_espresso', 'americano', 'latte', 'custom'],
  },
  pour_over: {
    hot: ['filter_black', 'latte', 'custom'],
    iced: ['filter_black', 'latte', 'custom'],
  },
  immersion: {
    hot: ['filter_black', 'latte', 'custom'],
    iced: ['filter_black', 'cold_brew', 'latte', 'custom'],
  },
  stovetop: {
    hot: ['filter_black', 'americano', 'cappuccino', 'latte', 'custom'],
    iced: ['filter_black', 'latte', 'custom'],
  },
  custom: { hot: EVERY_STYLE, iced: EVERY_STYLE },
};
const MILK: readonly DrinkStyle[] = ['cortado', 'flat_white', 'cappuccino', 'latte'];

export const drinkStylesOf = (archetype: Archetype, mode: TemperatureMode) =>
  STYLES[archetype][mode];

/** The style itself where it is offered, else the nearest that is. */
export function offeredStyle(style: DrinkStyle, archetype: Archetype, mode: TemperatureMode) {
  if (STYLES[archetype][mode].includes(style)) return style;
  return MILK.includes(style) ? 'latte' : firstDrinkStyle(archetype);
}

/** The part of an iced pour-over's water that starts as ice (docs/spec.md). */
const ICE_SHARE = 1 / 3;

/** Hot or Iced. Water that the recipe gave moves within the recipe, so it does not count as set. */
export function withTemperatureMode(draft: BrewDraft, temperatureMode: TemperatureMode): BrewDraft {
  const values = valuesOf(draft);
  if (values.temperatureMode === temperatureMode) return draft;
  const poured: Partial<BrewFormValues> = {};
  const { waterWeightGrams: water, iceWeightGrams: ice } = values;
  if (temperatureMode === 'hot' && ice !== null && hasField(draft.archetype, 'iceWeightGrams')) {
    poured.waterWeightGrams = roundTo((water ?? 0) + ice, 1);
    poured.iceWeightGrams = null;
  } else if (temperatureMode === 'iced' && draft.archetype === 'pour_over' && !ice && water) {
    poured.iceWeightGrams = roundTo(water * ICE_SHARE, 0);
    poured.waterWeightGrams = roundTo(water - poured.iceWeightGrams, 1);
  }
  const next = typeInto(draft, { temperatureMode });
  return draft.brew.edit || isPouredByHand(draft)
    ? typeInto(next, poured)
    : { ...next, filled: { ...next.filled, ...poured } };
}

const isPouredByHand = (draft: BrewDraft) =>
  isTyped(draft, 'waterWeightGrams') || isTyped(draft, 'iceWeightGrams');

// The grind, which belongs to a grinder.

/** Asks the predictor for a brew as it is filled in now. */
export type Predict = (values: BrewFormValues) => GrindPrediction | null;

function predicted(draft: BrewDraft, predict: Predict): BrewDraft {
  const prediction = predict(valuesOf(draft));
  return {
    ...draft,
    filled: { ...draft.filled, grindSetting: prediction?.recommendedGrind ?? null },
    basis: prediction?.basisLabel ?? null,
    burrsSwapped: false,
    recommended: draft.recommended === 'grindSetting' ? null : draft.recommended,
  };
}

/** How it is ground, which a grind that was only predicted follows. */
export function groundInto(
  draft: BrewDraft,
  changes: Partial<Pick<BrewFormValues, 'slowFed' | 'groundFrozen' | 'freezeIntervalId'>>,
  predict: Predict,
): BrewDraft {
  const next = typeInto(draft, changes);
  const isPredicted = draft.basis !== null || draft.filled.previousBrewId === null;
  return isPredicted && !isTyped(draft, 'grindSetting') ? predicted(next, predict) : next;
}

const isOfGrind = (field: GuidedField | null) => field === null || field === 'grindSetting';

/**
 * A grind that was filled in before all it is worked out from was there. `before` and `after` are the
 * brew as it is filled in without and with that. What the user set, or was filled in otherwise, stays.
 */
export function corrected(draft: BrewDraft, before: BrewDraft | null, after: BrewDraft | null) {
  const isAsFilled = (['grindSetting', 'grinderId', 'slowFed', 'freezeIntervalId'] as const).every(
    (field) => !isTyped(draft, field) && draft.filled[field] === before?.filled[field],
  );
  if (!after || !isAsFilled || after.filled.grinderId !== draft.filled.grinderId) return draft;
  const { basis, burrsSwapped } = after;
  // Advice for the dose or the yield says what filled that in, and the log changes neither.
  const { recommended } = [draft, after].every(({ recommended: field }) => isOfGrind(field))
    ? after
    : draft;
  return {
    ...draft,
    filled: { ...draft.filled, grindSetting: after.filled.grindSetting },
    basis,
    burrsSwapped,
    recommended,
  };
}

/**
 * Another grinder: its own grind and feeding. `again` is the brew as it would be filled in now,
 * which has the last grind when it is that grinder again.
 */
export function withGrinder(
  draft: BrewDraft,
  grinder: Pick<Grinder, 'id' | 'defaultSlowFed'> | null,
  again: BrewDraft | null,
  predict: Predict,
): BrewDraft {
  const next = without(draft, 'grinderId', 'grindSetting', 'slowFed');
  const id = grinder?.id ?? null;
  if (again && again.filled.grinderId === id) {
    const { grinderId, grindSetting, slowFed } = again.filled;
    const { basis, burrsSwapped, recommended } = again;
    return {
      ...next,
      filled: { ...next.filled, grinderId, grindSetting, slowFed },
      basis,
      burrsSwapped,
      recommended,
    };
  }
  const filled = { ...next.filled, slowFed: grinder?.defaultSlowFed ?? false };
  return predicted({ ...typeInto(next, { grinderId: id }), filled }, predict);
}

/**
 * The same draft for another bag or brewer: filled in anew by `next`, with what the user has set. A
 * portion is of its bag, and a grind of its grinder, so those stay behind.
 */
export function refilled(draft: BrewDraft, next: BrewDraft, predict: Predict): BrewDraft {
  const before = valuesOf(draft);
  let moved: BrewDraft = { ...next, id: draft.id, typed: draft.typed };
  moved.timedByHand = draft.timedByHand;
  if (next.filled.bagId !== before.bagId)
    moved = without(moved, 'groundFrozen', 'freezeIntervalId');
  const { temperatureMode: mode } = moved.typed;
  // The recipe is of the other kind, so its water moves as if Hot or Iced was pressed now.
  if (mode && mode !== next.filled.temperatureMode && !isPouredByHand(moved))
    moved = withTemperatureMode(without(moved, 'temperatureMode'), mode);
  const { grinderId } = valuesOf(moved);
  if (grinderId !== before.grinderId) moved = without(moved, 'grindSetting', 'slowFed');
  if (grinderId !== next.filled.grinderId) {
    // The grinder that was picked stays, and with it how it is fed.
    moved = { ...moved, filled: { ...moved.filled, slowFed: before.slowFed } };
    if (!isTyped(moved, 'grindSetting')) moved = predicted(moved, predict);
  }
  return moved;
}

// A saved brew that was made with something else after all. Nothing else of it changes, and picking
// what it has takes the change back, with what came along.

export function correctBrewer(
  draft: BrewDraft,
  { id, archetype }: { id: string; archetype: Archetype },
): BrewDraft {
  const next = { ...draft, archetype };
  return id === draft.filled.brewerId
    ? without(next, 'brewerId')
    : typeInto(next, { brewerId: id });
}

export const correctBag = (draft: BrewDraft, bagId: string): BrewDraft =>
  bagId === draft.filled.bagId
    ? without(draft, 'bagId', 'groundFrozen', 'freezeIntervalId')
    : typeInto(draft, { bagId, groundFrozen: false, freezeIntervalId: null });

export function correctGrinder(draft: BrewDraft, grinderId: string | null): BrewDraft {
  if (grinderId === null) return typeInto(draft, { grinderId, grindSetting: null });
  const next = draft.typed.grindSetting === null ? without(draft, 'grindSetting') : draft;
  return grinderId === draft.filled.grinderId
    ? without(next, 'grinderId')
    : typeInto(next, { grinderId });
}

// What follows from the numbers.

/** Grams in the cup, or poured, for each gram of coffee. Null while one is missing. */
export function ratioOf(
  archetype: Archetype,
  values: Pick<
    BrewFormValues,
    'doseGrams' | 'yieldGrams' | 'waterWeightGrams' | 'iceWeightGrams' | 'temperatureMode'
  >,
) {
  const { doseGrams, yieldGrams, waterWeightGrams, iceWeightGrams } = values;
  const ice = values.temperatureMode === 'iced' ? (iceWeightGrams ?? 0) : 0;
  const poured =
    archetype === 'espresso'
      ? yieldGrams
      : waterWeightGrams === null
        ? null
        : waterWeightGrams + ice;
  return poured && doseGrams ? fix6(poured / doseGrams) : null;
}

/** An immersion that was diluted, as it is drunk. Null without both waters. */
export function strengthOf(
  archetype: Archetype,
  values: Pick<BrewFormValues, 'doseGrams' | 'waterWeightGrams' | 'dilutionWaterGrams'>,
) {
  const { doseGrams, waterWeightGrams: water, dilutionWaterGrams: dilution } = values;
  return archetype === 'immersion' && water && dilution && doseGrams
    ? fix6((water + dilution) / doseGrams)
    : null;
}

/** From two hours on a steep is set in hours, and that of a cold brew always. */
export const isSteepInHours = ({ drinkStyle, steepTimeSeconds }: BrewFormValues) =>
  drinkStyle === 'cold_brew' || (steepTimeSeconds ?? 0) >= 7200;
