import { z } from 'zod';
import {
  type GuidedAction,
  type GuidedField,
  type GuidedStep,
  guidedActionSchema,
  guidedFieldSchema,
  guidedStepSchema,
  type TasteBucket,
} from '../lists';
import { type BurrEvent, burrHistory } from './burrs';
import { DRIFT_SHARE } from './defaults';
import { fix6, roundTo } from './rounding';
import { type GrinderScale, type GrindWay, turnBetween, turnGrind } from './scale';
import { type ChainedBrew, earlierBrews } from './session';

/** What each action changes. The others leave the recipe as it is. */
const CHANGES: Partial<Record<GuidedAction, GuidedField>> = {
  dose: 'doseGrams',
  grind_finer: 'grindSetting',
  grind_coarser: 'grindSetting',
  yield_up: 'yieldGrams',
  yield_down: 'yieldGrams',
  manual: 'grindSetting',
};

/** `brewLogs.guidedRecommendation` (docs/algorithms.md, "The recommendation"). */
export const guidedRecommendationSchema = z
  .strictObject({
    version: z.literal(1),
    action: guidedActionSchema,
    field: guidedFieldSchema.nullable(),
    from: z.number().min(-9999).max(9999).nullable(),
    value: z.number().min(-9999).max(9999).nullable(),
    steps: z.int().min(1).nullable(),
    nextStep: guidedStepSchema.nullable(),
    dialedIn: z.boolean(),
  })
  .refine(({ field, value }) => (field === null) === (value === null), {
    error: 'A value needs its field, and a field its value',
  })
  .refine(({ action, field }) => field === null || field === CHANGES[action], {
    error: 'This action does not change that field',
  })
  // Without a setting to start from, a grind action still says which way to turn.
  .refine(({ action, field }) => field !== null || !CHANGES[action] || /^grind_/.test(action), {
    error: 'This action needs a value',
  });
export type GuidedRecommendation = z.infer<typeof guidedRecommendationSchema>;

/** What was measured of a shot. */
type Measured = { doseGrams: number; yieldGrams: number | null; brewTimeSeconds: number | null };

/** The guided fields of a brew. */
type GuidedFields = {
  guidedStep: GuidedStep | null;
  guidedRecommendation: GuidedRecommendation | null;
  guidedAccepted: boolean | null;
};

export type PreviousShot = Measured &
  Omit<GuidedFields, 'guidedStep'> & { tasteBucket: TasteBucket | null };

export type GuidedShot = Measured & {
  tasteBucket: TasteBucket;
  /** The brew's `guidedStep`. */
  step: GuidedStep;
  grindSetting: number | null;
  grinder: GrinderScale | null;
  /** From `sessionBasket`. */
  basketGrams: number;
  /** From `previousShot`. */
  previous: PreviousShot | null;
};

/** The grinder can do no better, so nothing changes until the coffee does. */
const SETTLED: GuidedAction[] = ['between', 'limit_finer', 'limit_coarser'];

/**
 * The shot whose recommendation led to this one, or null. One that says nothing about the recipe is
 * passed over, because it channeled or was not measured or tasted. So is all that came from another
 * grinder or other burrs. Of shots in a row that a grinder was settled at, it is the first, so that
 * beans which age a little every day are seen to.
 */
export function previousShot<B extends ChainedBrew & PreviousShot & { grinderId: string | null }>(
  brew: Pick<ChainedBrew, 'previousBrewId' | 'brewedAt'> & { grinderId: string | null },
  brews: readonly B[],
  events: readonly BurrEvent[],
): B | null {
  const { baselineAt } = burrHistory(brew.grinderId ?? '', events);
  const baseline = baselineAt(brew.brewedAt);
  let found: B | null = null;
  for (const earlier of earlierBrews(brew, brews)) {
    if (earlier.grinderId !== brew.grinderId || baselineAt(earlier.brewedAt) !== baseline) break;
    const action = earlier.guidedRecommendation?.action;
    if (!action || action === 'puck_prep' || action === 'measure') continue;
    if (found && action !== found.guidedRecommendation?.action) break;
    found = earlier;
    if (!SETTLED.includes(action)) break;
  }
  return found;
}

/** In seconds to a 1:2 shot, both ends included. */
const FLOW_WINDOW = { least: 25, most: 35 };
/** Past these a coffee that was dialed in has drifted. */
const DRIFT_WINDOW = { least: 20, most: 40 };
const DOSE_TOLERANCE_GRAMS = 0.5;
const TARGET_RATIO = 2;
const RATIO_WINDOW = { least: 1.8, most: 2.2 };
/** Step 3 moves the yield by this share of the dose, and no further than these ratios. */
const YIELD_MOVE = 0.3;
const YIELD_LIMITS = { least: 1.3, most: 3 };
/** A coarse move is this share of the scale, in whole steps of the grinder. */
const COARSE_SHARE = 0.05;
const MOST_COARSE_STEPS = 3;

type Unbalanced = Exclude<TasteBucket, 'balanced' | 'both_sour_bitter'>;
type YieldWay = 'up' | 'down';

const CURES: Record<Unbalanced, { yield: YieldWay; grind: GrindWay }> = {
  sour: { yield: 'up', grind: 'finer' },
  syrupy: { yield: 'up', grind: 'coarser' },
  bitter: { yield: 'down', grind: 'coarser' },
  watery: { yield: 'down', grind: 'finer' },
};

/** A recommendation that fills nothing in on the next shot. */
function advice(action: GuidedAction, nextStep: GuidedStep): GuidedRecommendation {
  return {
    version: 1,
    action,
    field: null,
    from: null,
    value: null,
    steps: null,
    nextStep,
    dialedIn: false,
  };
}

function flowOf({ doseGrams, yieldGrams, brewTimeSeconds }: Measured) {
  if (!yieldGrams || !brewTimeSeconds) return null;
  return fix6((brewTimeSeconds * TARGET_RATIO * doseGrams) / yieldGrams);
}

/** Which way to turn the grinder to bring a flow into a window, or null when it is in it. */
function wayInto(flow: number | null, { least, most }: { least: number; most: number }) {
  if (flow === null) return null;
  if (flow < least) return 'finer';
  return flow > most ? 'coarser' : null;
}

/** The grind move a recommendation asked for at a step, or null. */
function grindMove(recommendation: GuidedRecommendation | null, step: GuidedStep): GrindWay | null {
  if (recommendation?.nextStep !== step) return null;
  if (recommendation.action === 'grind_finer') return 'finer';
  return recommendation.action === 'grind_coarser' ? 'coarser' : null;
}

/** The previous shot's recommendation when it was followed: `last` in the document. */
function followed(previous: PreviousShot | null) {
  const last = previous?.guidedAccepted ? previous.guidedRecommendation : null;
  if (!last || last.action === 'manual') return null;
  return last.value !== null && last.value === last.from ? null : last;
}

/** The flow has left the window since the coffee was dialed in, so the bag has aged. */
function hasDrifted(shot: GuidedShot, last: GuidedRecommendation | null) {
  const way = wayInto(flowOf(shot), DRIFT_WINDOW);
  if (way === null) return false;
  if (last === null || shot.previous === null) return true;
  // After a change of the recipe the flow is meant to move.
  if (CHANGES[last.action]) return false;
  const before = flowOf(shot.previous);
  if (!SETTLED.includes(last.action) || before === null) return true;
  // Where the grinder can do no better the flow may always have been out, or at the edge. Going back
  // to step 2 for that would start the same round of changes again, for good.
  const moved = fix6((flowOf(shot) ?? before) / before - 1);
  return way === 'coarser' ? moved > DRIFT_SHARE : moved < -DRIFT_SHARE;
}

function grind(
  { grinder, grindSetting }: GuidedShot,
  way: GrindWay,
  steps: number | null,
  nextStep: GuidedStep,
): GuidedRecommendation {
  const turn = { ...advice(`grind_${way}`, nextStep), steps };
  if (grinder === null || grindSetting === null || steps === null) return turn;
  const value = turnGrind(grindSetting, way, steps, grinder);
  if (value === null) return advice(`limit_${way}`, nextStep);
  return { ...turn, field: 'grindSetting', from: grindSetting, value };
}

/** A new yield in whole grams, or null when that does not move it the way it should. */
function yieldTo(
  { yieldGrams }: GuidedShot,
  way: YieldWay,
  grams: number,
  nextStep: GuidedStep,
): GuidedRecommendation | null {
  const value = roundTo(grams, 0);
  if (yieldGrams === null || (way === 'up' ? value <= yieldGrams : value >= yieldGrams)) {
    return null;
  }
  return { ...advice(`yield_${way}`, nextStep), field: 'yieldGrams', from: yieldGrams, value };
}

const opposite = (a: GrindWay | null, b: GrindWay) => a !== null && a !== b;

function coarseSteps({ scaleMin, scaleMax, scaleStep }: GrinderScale) {
  const steps = Math.floor(fix6((COARSE_SHARE * (scaleMax - scaleMin)) / scaleStep));
  return Math.max(1, Math.min(MOST_COARSE_STEPS, steps));
}

/** Step 2: a grind that runs in 25 to 35 s at 1:2. Null means go on to step 3. */
function coarseGrind(shot: GuidedShot, last: GuidedRecommendation | null) {
  const flow = flowOf(shot);
  if (flow === null || !shot.yieldGrams) return advice('measure', 2);
  const way = wayInto(flow, FLOW_WINDOW);
  if (way !== null) {
    const moved = grindMove(last, 2);
    const single = moved !== null && last?.steps === 1;
    // One step too far each way: the window falls between two settings.
    if (single && opposite(moved, way)) return null;
    const small = single || opposite(moved, way);
    return grind(shot, way, small ? 1 : shot.grinder && coarseSteps(shot.grinder), 2);
  }
  const ratio = roundTo(shot.yieldGrams / shot.doseGrams, 2);
  const target = TARGET_RATIO * shot.doseGrams;
  if (ratio < RATIO_WINDOW.least) return yieldTo(shot, 'up', target, 2);
  return ratio > RATIO_WINDOW.most ? yieldTo(shot, 'down', target, 2) : null;
}

/** Step 3: taste by the yield. Null means go on to step 4. */
function yieldRatio(shot: GuidedShot, taste: Unbalanced, last: GuidedRecommendation | null) {
  const { doseGrams, yieldGrams } = shot;
  if (!yieldGrams) return advice('measure', 3);
  const way = CURES[taste].yield;
  const undone = way === 'up' ? 'yield_down' : 'yield_up';
  if (last?.action === undone && last.nextStep === 3) return null;
  const ratio = fix6(yieldGrams / doseGrams);
  if (way === 'up' ? ratio >= YIELD_LIMITS.most : ratio <= YIELD_LIMITS.least) return null;
  const grams = yieldGrams + (way === 'up' ? YIELD_MOVE : -YIELD_MOVE) * doseGrams;
  const least = YIELD_LIMITS.least * doseGrams;
  const most = YIELD_LIMITS.most * doseGrams;
  return yieldTo(shot, way, Math.min(Math.max(grams, least), most), 3);
}

/** Step 4: taste by the grind, one step at a time. */
function fineGrind(shot: GuidedShot, taste: Unbalanced, last: GuidedRecommendation | null) {
  const way = CURES[taste].grind;
  const before = shot.previous?.tasteBucket;
  // The setting that way was tried already, just now or before the last `between`.
  const tried =
    opposite(grindMove(last, 4), way) ||
    (last?.action === 'between' &&
      before != null &&
      before !== 'balanced' &&
      before !== 'both_sour_bitter' &&
      CURES[before].grind === way);
  return tried ? advice('between', 4) : grind(shot, way, 1, 4);
}

/**
 * One next action from one shot of espresso and how it tasted (docs/algorithms.md, "Guided
 * espresso"). `guidedText` puts it in words.
 */
export function diagnose(shot: GuidedShot): GuidedRecommendation {
  const { tasteBucket: taste, step, doseGrams, basketGrams } = shot;
  if (taste === 'both_sour_bitter') return advice('puck_prep', step);
  if (taste === 'balanced') return { ...advice('keep', 4), dialedIn: true };
  if (step === 1 && fix6(Math.abs(doseGrams - basketGrams)) > DOSE_TOLERANCE_GRAMS) {
    return { ...advice('dose', 1), field: 'doseGrams', from: doseGrams, value: basketGrams };
  }
  const last = followed(shot.previous);
  const from = step === 1 || (step > 2 && hasDrifted(shot, last)) ? 2 : step;
  return (
    (from === 2 ? coarseGrind(shot, last) : null) ??
    (from < 4 ? yieldRatio(shot, taste, last) : null) ??
    fineGrind(shot, taste, last)
  );
}

/** The recommendation that stands for a next grind the user set by hand, stored as accepted. */
export function manualGrind(
  brew: Pick<GuidedFields, 'guidedStep' | 'guidedRecommendation'> & { grindSetting: number | null },
  value: number,
): GuidedRecommendation {
  const { guidedStep, guidedRecommendation, grindSetting } = brew;
  return {
    version: 1,
    action: 'manual',
    field: 'grindSetting',
    from: grindSetting,
    value,
    steps: null,
    nextStep: guidedRecommendation ? guidedRecommendation.nextStep : guidedStep,
    dialedIn: false,
  };
}

/**
 * A recommendation with the value the user chose instead, which is what is stored. The next shot is
 * judged by the change that was made. A grind turned the other way, or not at all, is their own.
 */
export function withValue(
  recommendation: GuidedRecommendation,
  value: number,
  grinder: GrinderScale | null,
): GuidedRecommendation {
  const { action, field, from } = recommendation;
  if (field === null) return recommendation;
  if (field === 'yieldGrams' && from !== null && value !== from) {
    return { ...recommendation, action: value > from ? 'yield_up' : 'yield_down', value };
  }
  if (field !== 'grindSetting' || action === 'manual') return { ...recommendation, value };
  const turn = from !== null && grinder ? turnBetween(from, value, grinder) : null;
  if (turn && action === `grind_${turn.way}`)
    return { ...recommendation, value, steps: turn.steps };
  return { ...recommendation, action: 'manual', value, steps: null };
}

/**
 * Whether a recommendation asks for a change the user can take or leave. One that does not is
 * stored with `guidedAccepted: true` at once.
 */
export function needsAnswer({ action }: Pick<GuidedRecommendation, 'action'>) {
  return CHANGES[action] !== undefined;
}

/** The `guidedStep` of a brew cloned from `previous`, or of the first of a session for null. */
export function nextGuidedStep(previous: GuidedFields | null): GuidedStep {
  if (!previous) return 1;
  const { guidedStep, guidedRecommendation, guidedAccepted } = previous;
  const next = guidedAccepted === false ? null : guidedRecommendation?.nextStep;
  return next ?? guidedStep ?? 1;
}

/** The dose a session keeps to. `session` is from `brewSession`, with the shot itself in it. */
export function sessionBasket(
  brewer: { defaultBasketGrams: number | null },
  session: readonly { doseGrams: number }[],
) {
  return brewer.defaultBasketGrams ?? session[0]?.doseGrams ?? null;
}

export type GuidedText = { headline: string; why: string };

/**
 * A recommendation in words: one action and one sentence why. `format` writes the numbers, as the
 * engine knows no locale.
 */
export function guidedText(
  { action, value, nextStep }: GuidedRecommendation,
  format: (value: number) => string = String,
): GuidedText {
  const shown = value === null ? '' : format(value);
  const to = value === null ? '' : `: ${shown}`;
  switch (action) {
    case 'dose':
      return {
        headline: `Use ${shown} g of coffee`,
        why: 'Keeping the dose the same means only one thing changes at a time.',
      };
    case 'grind_finer':
      return nextStep === 4
        ? {
            headline: `Grind a touch finer${to}`,
            why: 'A small step brings out a little more sweetness and body.',
          }
        : {
            headline: `Grind finer${to}`,
            why: 'The water ran through too fast to take enough flavor from the coffee.',
          };
    case 'grind_coarser':
      return nextStep === 4
        ? {
            headline: `Grind a touch coarser${to}`,
            why: 'A small step takes the harsh or heavy edge off.',
          }
        : {
            headline: `Grind coarser${to}`,
            why: 'The water ran through too slowly, which pulls out bitterness.',
          };
    case 'yield_up':
      return {
        headline: `Let it run to ${shown} g in the cup`,
        why:
          nextStep === 2
            ? 'Twice the weight of the dose is the starting point to compare from.'
            : 'More water through the coffee softens sharp or heavy flavors.',
      };
    case 'yield_down':
      return {
        headline: `Stop at ${shown} g in the cup`,
        why:
          nextStep === 2
            ? 'Twice the weight of the dose is the starting point to compare from.'
            : 'Stopping sooner leaves bitterness behind and keeps the cup stronger.',
      };
    case 'puck_prep':
      return {
        headline: 'Keep the recipe, redo the puck',
        why: 'Sour and bitter together usually means water found a crack in the puck, the pressed coffee, so spread and tamp it evenly.',
      };
    case 'keep':
      return {
        headline: "That's it. Keep this recipe",
        why: 'You found the balance, so repeat it.',
      };
    case 'measure':
      return {
        headline: 'Time and weigh the next shot',
        why: 'Without the time and the weight in the cup, the next change would be a guess.',
      };
    case 'between':
      return {
        headline: 'Stay with this grind',
        why: 'You are between two settings, which is as close as this grinder gets.',
      };
    case 'limit_finer':
      return {
        headline: 'Your grinder is at its finest',
        why: "It can't go finer, so try a slightly larger dose.",
      };
    case 'limit_coarser':
      return {
        headline: 'Your grinder is at its coarsest',
        why: "It can't go coarser, so try a slightly smaller dose.",
      };
    case 'manual':
      return { headline: `Next grind${to}`, why: 'You set this one yourself.' };
  }
}
