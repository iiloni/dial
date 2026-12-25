import type { BrewLog, TasteBucket } from '@dial/shared';
import {
  diagnose,
  type GuidedRecommendation,
  manualGrind,
  needsAnswer,
  previousShot,
  sessionBasket,
  withValue,
} from '@dial/shared/engine/guided';
import { brewSession } from '@dial/shared/engine/session';
import { updateBrew } from './brews';
import { hasNextShot } from './guidedPlan';
import { brewers } from './synced/brewers';
import { brewLogs } from './synced/brewLogs';
import { burrZeroEvents } from './synced/burrZeroEvents';
import { grinders } from './synced/grinders';
import { getMode } from './userSettings';

/** What follows from how a brew tasted. The three are always sent together. */
export type Advice = {
  tasteBucket: TasteBucket | null;
  guidedRecommendation: GuidedRecommendation | null;
  guidedAccepted: boolean | null;
};

/** What the engine says of an espresso, whichever mode it was made in. */
function diagnosed(brew: BrewLog, tasteBucket: TasteBucket, brews: readonly BrewLog[]) {
  const brewer = brewers.get(brew.brewerId);
  return diagnose({
    ...brew,
    tasteBucket,
    step: brew.guidedStep ?? 1,
    grinder: grinders.get(brew.grinderId ?? '') ?? null,
    basketGrams:
      sessionBasket(
        { defaultBasketGrams: brewer?.defaultBasketGrams ?? null },
        brewSession(brew, brews),
      ) ?? brew.doseGrams,
    previous: previousShot(brew, brews, [...burrZeroEvents.values()]),
  });
}

/**
 * A brew's taste with the recommendation that goes with it (docs/spec.md, "Guided espresso"). `brew`
 * is as it is after an edit. Once a next shot has been made from it, the recommendation stays what
 * that shot followed. A next grind that was set by hand stays too, for as long as its grinder does.
 * Only in Guided new advice takes its place: there it is one that was turned round, which was about
 * the old taste.
 *
 * A change is stored as not answered in both modes. In Streamlined nobody saw it, so the engine must
 * not take it for one that was made.
 */
export function adviceFor(brew: BrewLog, tasteBucket: TasteBucket | null): Advice {
  const { guidedRecommendation: before, guidedAccepted } = brew;
  const brews = [...brewLogs.values()];
  if (hasNextShot(brew.id, brews))
    return { tasteBucket, guidedRecommendation: before, guidedAccepted };

  const made =
    brew.archetype === 'espresso' && tasteBucket ? diagnosed(brew, tasteBucket, brews) : null;
  const isOwn =
    (made === null || getMode() === 'streamlined') &&
    before?.action === 'manual' &&
    guidedAccepted === true &&
    before.value !== null;
  if (isOwn && brewLogs.get(brew.id)?.grinderId === brew.grinderId)
    return {
      tasteBucket,
      guidedRecommendation: manualGrind(
        { ...brew, guidedRecommendation: made },
        before.value as number,
      ),
      guidedAccepted: true,
    };
  return {
    tasteBucket,
    guidedRecommendation: made,
    // What asks for no change has nothing to accept.
    guidedAccepted: made && !needsAnswer(made) ? true : null,
  };
}

/** Stores how a brew tasted, or that nobody says. */
export function setTaste(id: string, tasteBucket: TasteBucket | null) {
  const brew = brewLogs.get(id);
  if (brew) updateBrew(id, adviceFor(brew, tasteBucket));
}

/** The grind that was set by hand for the shot after this one, or null. */
export const nextGrindOf = ({ guidedRecommendation: next, guidedAccepted }: BrewLog) =>
  next?.action === 'manual' && guidedAccepted ? next.value : null;

/** Streamlined's Next shot: takes the place of what the engine said. */
export function setNextGrind(id: string, value: number) {
  const brew = brewLogs.get(id);
  if (!brew) return;
  updateBrew(id, {
    tasteBucket: brew.tasteBucket,
    guidedRecommendation: manualGrind(brew, value),
    guidedAccepted: true,
  });
}

/** Guided's answer to the advice after a shot: the value to take over, or null for Not now. */
export function answerAdvice(id: string, answer: { value: number | null } | null) {
  const brew = brewLogs.get(id);
  if (!brew?.guidedRecommendation) return;
  const { tasteBucket, guidedRecommendation: given, grinderId } = brew;
  const grinder = grinders.get(grinderId ?? '') ?? null;
  const value = answer?.value ?? null;
  updateBrew(id, {
    tasteBucket,
    // As it was given, it keeps the number of steps that the rule asked for.
    guidedRecommendation:
      value === null || value === given.value ? given : withValue(given, value, grinder),
    guidedAccepted: answer !== null,
  });
}
