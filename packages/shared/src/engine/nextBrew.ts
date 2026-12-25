import type { Brewer } from '../brewers';
import { type BrewLog, type CreateBrew, firstDrinkStyle } from '../brews';
import { defaultGrinder } from '../grinders';
import type { GuidedField } from '../lists';
import { firstOpenPortion } from './age';
import type { Instant } from './days';
import { STARTING_RECIPES } from './defaults';
import { nextGuidedStep } from './guided';
import type { BrewHistory, HistoryBag } from './history';
import type { GrindPrediction } from './predictor';
import { roundTo } from './rounding';

export type BrewingBrewer = Pick<
  Brewer,
  'id' | 'archetype' | 'defaultBasketGrams' | 'defaultWaterTempC' | 'defaultTargetRatio'
>;

/** Everything a new brew is logged with, but for its id, when it was done and who drank it. */
export type BrewValues = Required<Omit<CreateBrew, 'id' | 'brewedAt' | 'servings'>>;

export type NextBrew = {
  /**
   * What it was filled in from: 1, a brew of this bag and brewer; 2, one of another bag of the
   * coffee; 3, one of another coffee; 4, the brewer's defaults.
   */
  source: 1 | 2 | 3 | 4;
  /** The brew it was filled in from. Its times are shown beside the empty fields. */
  clonedFrom: BrewLog | null;
  values: BrewValues;
  /** Where the grind comes from when it was predicted. */
  prediction: GrindPrediction | null;
  /** The grind is a reading from before the burrs were swapped, which means little now. */
  burrsSwapped: boolean;
  /** The field that an accepted recommendation filled in. */
  recommended: GuidedField | null;
};

type Source = { source: 1 | 2 | 3; brew: BrewLog };

function findSource(
  bag: HistoryBag,
  brewer: BrewingBrewer,
  history: BrewHistory,
  from: string | null,
): Source | null {
  const placed = (brew: BrewLog): Source => ({
    source: brew.bagId === bag.id ? 1 : brew.coffeeId === bag.coffeeId ? 2 : 3,
    brew,
  });
  const again = from === null ? undefined : history.brew(from);
  if (again?.brewerId === brewer.id) return placed(again);
  const ofBag = history.ofBag(bag.id).find(({ brewerId }) => brewerId === brewer.id);
  if (ofBag) return placed(ofBag);
  const ofBrewer = history.ofBrewer(brewer.id);
  const latest = ofBrewer.find(({ coffeeId }) => coffeeId === bag.coffeeId) ?? ofBrewer[0];
  return latest ? placed(latest) : null;
}

/** The brewer's own recipe, or its archetype's (docs/spec.md, "Starting recipes"). */
function startingRecipe(brewer: BrewingBrewer) {
  const usual = STARTING_RECIPES[brewer.archetype];
  const doseGrams = brewer.defaultBasketGrams ?? usual.doseGrams;
  const poured = roundTo(doseGrams * (brewer.defaultTargetRatio ?? usual.ratio), 0);
  const isEspresso = brewer.archetype === 'espresso';
  return {
    temperatureMode: 'hot' as const,
    drinkStyle: firstDrinkStyle(brewer.archetype),
    drinkStyleCustom: null,
    doseGrams,
    waterTempC: brewer.defaultWaterTempC ?? usual.waterTempC,
    yieldGrams: isEspresso ? poured : null,
    waterWeightGrams: isEspresso ? null : poured,
    iceWeightGrams: null,
    dilutionWaterGrams: null,
    steepTimeSeconds: null,
    pressureNote: null,
    extractionParams: null,
  };
}

function recipeOf(brew: BrewLog) {
  return {
    temperatureMode: brew.temperatureMode,
    drinkStyle: brew.drinkStyle,
    drinkStyleCustom: brew.drinkStyleCustom,
    doseGrams: brew.doseGrams,
    waterTempC: brew.waterTempC,
    yieldGrams: brew.yieldGrams,
    waterWeightGrams: brew.waterWeightGrams,
    iceWeightGrams: brew.iceWeightGrams,
    dilutionWaterGrams: brew.dilutionWaterGrams,
    steepTimeSeconds: brew.steepTimeSeconds,
    pressureNote: brew.pressureNote,
    extractionParams: brew.extractionParams,
  };
}

/**
 * What the next brew of a bag with a brewer starts from (docs/algorithms.md, "Cloning a brew").
 * `from` names a brew to make again, which goes before the latest one.
 */
export function nextBrew({
  bag,
  brewer,
  history,
  at,
  from = null,
}: {
  bag: HistoryBag;
  brewer: BrewingBrewer;
  history: BrewHistory;
  /** Now: how old the beans are decides where the grind starts. */
  at: Instant;
  from?: string | null;
}): NextBrew {
  const found = findSource(bag, brewer, history, from);
  const brew = found?.brew ?? null;
  /** The brew before this one, whose recipe goes on. */
  const previous = found?.source === 1 ? found.brew : null;

  const portion = firstOpenPortion(bag.portions);
  const groundFrozen =
    portion !== null && (bag.status === 'frozen' || previous?.groundFrozen === true);
  const freezeIntervalId = groundFrozen ? portion.id : null;

  const usable = history.grinders.find(
    ({ id, archivedAt }) => id === brew?.grinderId && archivedAt === null,
  );
  // One of coffee that was bought ground has no grinder, and neither has the next.
  const needsNone = brew !== null && brew.grinderId === null;
  const grinder = usable ?? (needsNone ? null : defaultGrinder(history.grinders));
  const slowFed = brew?.slowFed ?? grinder?.defaultSlowFed ?? false;

  let burrsSwapped = false;
  let prediction: GrindPrediction | null = null;
  let grindSetting: number | null = null;
  /** A setting of the previous brew as the grinder reads now. Null when it says nothing anymore. */
  let translate: ((setting: number) => number) | null = null;
  if (previous && (usable || needsNone)) {
    const { brewedAt } = previous;
    const burrs = usable && history.burrs(usable.id);
    burrsSwapped = burrs !== undefined && burrs.baselineAt(brewedAt) !== burrs.currentBaseline;
    if (!burrsSwapped)
      translate = (setting) =>
        burrs?.stitch({ brewedAt, grindSetting: setting }).adjusted ?? setting;
    const { grindSetting: raw } = previous;
    grindSetting = raw === null ? null : (translate?.(raw) ?? raw);
  } else {
    prediction = history.startingGrind({
      bag,
      archetype: brewer.archetype,
      grinderId: grinder?.id ?? null,
      slowFed,
      lot: freezeIntervalId ?? 'counter',
      at,
    });
    grindSetting = prediction?.recommendedGrind ?? null;
  }

  const values: BrewValues = {
    ...(brew ? recipeOf(brew) : startingRecipe(brewer)),
    bagId: bag.id,
    brewerId: brewer.id,
    grinderId: grinder?.id ?? null,
    previousBrewId: previous?.id ?? null,
    groundFrozen,
    freezeIntervalId,
    grindSetting,
    slowFed,
    // Measured each time.
    preInfusionSeconds: null,
    brewTimeSeconds: null,
    tasteBucket: null,
    rating: null,
    notes: null,
    guidedStep: brewer.archetype === 'espresso' ? nextGuidedStep(previous) : null,
    guidedRecommendation: null,
    guidedAccepted: null,
  };

  let recommended: GuidedField | null = null;
  const { field = null, value = null } =
    (previous?.guidedAccepted && previous.guidedRecommendation) || {};
  if (field !== null && value !== null) {
    if (field !== 'grindSetting') {
      values[field] = value;
      recommended = field;
    } else if (translate) {
      values.grindSetting = translate(value);
      recommended = field;
    }
  }
  return {
    source: found?.source ?? 4,
    clonedFrom: brew,
    values,
    prediction,
    burrsSwapped,
    recommended,
  };
}
