import type { BrewLog, Grinder, GuidedField, GuidedStep } from '@dial/shared';
import {
  type GuidedRecommendation,
  guidedText,
  needsAnswer,
  nextGuidedStep,
} from '@dial/shared/engine/guided';
import type { BrewHistory } from '@dial/shared/engine/history';
import { type BrewDraft, isTyped, valuesOf } from './brewForm';
import { settingText } from './brewText';
import { gramsText } from './cellarText';

/**
 * What Guided says of an espresso before it is pulled (docs/spec.md, "Guided espresso"): the step,
 * the one thing to change and why. It judges nothing: that was done with the taste of the last shot.
 */
export type GuidedPlan = {
  step: GuidedStep;
  /** This recipe was found, and is only repeated. */
  isDialedIn: boolean;
  /** What stands out. Null while the recipe stays as it is. The other fields of a step are locked. */
  field: GuidedField | null;
  headline: string | null;
  why: string | null;
  /** The last shot's advice while nobody has taken or declined it: from Streamlined, or put off. */
  pending: PendingAdvice | null;
};
export type PendingAdvice = {
  /** The shot it was given for. */
  id: string;
  field: GuidedField | null;
  /** As the grinder reads now. */
  value: number | null;
};

/** The recommendation on a shot is what the shot after it followed, so it stays from then on. */
export const hasNextShot = (
  id: string,
  brews: Iterable<Pick<BrewLog, 'previousBrewId' | 'deletedAt'>>,
) => {
  for (const { previousBrewId, deletedAt } of brews)
    if (previousBrewId === id && deletedAt === null) return true;
  return false;
};

const FIELD_OF_STEP: Record<GuidedStep, GuidedField> = {
  1: 'doseGrams',
  2: 'grindSetting',
  3: 'yieldGrams',
  4: 'grindSetting',
};
const HOW_TO: Record<GuidedStep, (doubled: string) => string> = {
  1: () => 'Weigh the same dose every time, so that only one thing changes.',
  2: (doubled) => `Aim for ${doubled} in 25 to 35 seconds. A finer grind runs slower.`,
  3: () => 'Keep the grind, and try a little more or less coffee in the cup.',
  4: () => 'Turn the grinder one small step at a time, until it tastes right.',
};

/** A recommendation in words, with a grind as its grinder's stepper writes it: "4.0". */
export const adviceText = (recommendation: GuidedRecommendation, grinder: Grinder | null) =>
  guidedText(recommendation, (value) =>
    settingText(
      value,
      recommendation.field === 'grindSetting' && grinder !== null ? grinder : undefined,
    ),
  );

/** What an answered recommendation leaves to do. */
function followed(recommendation: GuidedRecommendation, grinder: Grinder | null) {
  const { headline, why } = adviceText(recommendation, grinder);
  switch (recommendation.action) {
    case 'puck_prep':
    case 'between':
      return { field: null, headline, why };
    case 'keep':
      return null;
    case 'measure':
      // What is in the cup has to be typed: the timer does the rest.
      return { field: 'yieldGrams' as const, headline, why: null };
    case 'limit_finer':
    case 'limit_coarser':
      return { field: 'doseGrams' as const, headline, why };
    default:
      // The why was read with the taste. Here the number to set counts.
      return { field: recommendation.field ?? ('grindSetting' as const), headline, why: null };
  }
}

/** Null for a brewer that has no steps. */
export function guidedPlan(draft: BrewDraft, history: BrewHistory): GuidedPlan | null {
  if (draft.archetype !== 'espresso') return null;
  const values = valuesOf(draft);
  const { previousBrewId, grinderId } = values;
  const step = values.guidedStep ?? 1;
  const previous = previousBrewId === null ? undefined : history.brew(previousBrewId);
  const isDialedIn =
    history.previousShot({ previousBrewId, grinderId, brewedAt: new Date() })?.guidedRecommendation
      ?.dialedIn === true;
  const plan = { step, isDialedIn, pending: null };

  if (!previous)
    return {
      ...plan,
      field: FIELD_OF_STEP[step],
      headline: null,
      why:
        grinderId !== null && values.grindSetting === null
          ? 'Weigh this dose, note the grind you use now, and time the shot.'
          : 'Weigh this dose, time the shot, and then say how it tasted.',
    };
  if (draft.burrsSwapped || previous.grinderId !== grinderId)
    return {
      ...plan,
      field: 'grindSetting',
      headline: null,
      why: 'The grinder has changed, so this grind is only a first try.',
    };

  const { guidedRecommendation: given, guidedAccepted, brewedAt } = previous;
  if (given && guidedAccepted !== false) {
    const { field } = given;
    const grinder = history.grinders.find(({ id }) => id === grinderId) ?? null;
    const value =
      field === 'grindSetting' && given.value !== null && grinderId !== null
        ? history.burrs(grinderId).stitch({ brewedAt, grindSetting: given.value }).adjusted
        : given.value;
    // A draft can be older than the advice. Its coffee may be ground, so that is asked and not set.
    const isFilled =
      guidedAccepted === true &&
      (field === null || (draft.recommended === field && draft.filled[field] === value));
    if (!needsAnswer(given) || isFilled) {
      const next = followed({ ...given, value }, grinder);
      if (next) return { ...plan, ...next };
    } else if (!(field && isTyped(draft, field)) && !hasNextShot(previous.id, history.brews)) {
      const text = adviceText({ ...given, value }, grinder);
      return { ...plan, field: null, ...text, pending: { id: previous.id, field, value } };
    }
  }
  if (isDialedIn)
    return { ...plan, field: null, headline: null, why: 'You found this recipe, so repeat it.' };
  return {
    ...plan,
    field: FIELD_OF_STEP[step],
    headline: null,
    why: HOW_TO[step](gramsText(values.doseGrams * 2)),
  };
}

/**
 * A draft that was there before the last shot's advice was answered. One that is still worked out
 * from the rows follows by itself. What earlier advice had filled in goes back to the last shot's
 * own, so that only one thing changes.
 */
export function withAnswer(
  draft: BrewDraft,
  { field, value }: PendingAdvice,
  previous: BrewLog,
  history: BrewHistory,
): BrewDraft {
  const { doseGrams, yieldGrams, grindSetting, grinderId, brewedAt } = previous;
  const filled = { ...draft.filled, guidedStep: nextGuidedStep(previous) };
  if (draft.recommended === 'doseGrams') filled.doseGrams = doseGrams;
  if (draft.recommended === 'yieldGrams') filled.yieldGrams = yieldGrams;
  if (draft.recommended === 'grindSetting')
    filled.grindSetting =
      grindSetting === null || grinderId === null
        ? grindSetting
        : history.burrs(grinderId).stitch({ brewedAt, grindSetting }).adjusted;
  if (!previous.guidedAccepted || field === null || value === null)
    return { ...draft, filled, recommended: null };
  return { ...draft, filled: { ...filled, [field]: value }, recommended: field };
}

/** Why a field that is not this step's stays as it is, for someone who wants to change it. */
export function lockedWhy(
  field: GuidedField,
  { step, isDialedIn, field: open, pending }: GuidedPlan,
  value: string,
) {
  switch (field) {
    case 'doseGrams':
      return 'The dose is the ground coffee you weigh in. While it stays the same, you can taste what the other changes do.';
    case 'yieldGrams':
      return `The yield is the weight of the coffee in the cup, so stop the shot at ${value}. If it came out different, set what the scale says.`;
    case 'grindSetting':
      if (isDialedIn)
        return 'You found this grind, so keep it for as long as the shots taste good.';
      if (open === null && !pending)
        return 'The recipe stays as it is for this shot, so that you can compare the two.';
      return step === 1
        ? 'The first shot shows which way to turn the grinder, so start from here.'
        : 'If the grind changed too, you could not tell which of the two you taste.';
  }
}
