import type { Archetype, RoastLevel } from '../lists';

/**
 * Every number docs/algorithms.md marks **(default)**, and the starting recipes of docs/spec.md: a
 * starting point the owner did not decide. Changing one needs no migration, only the same change in
 * that page.
 */

/** "Freshness": the peak window in days, both ends included. */
export const PEAK_DAYS: Record<RoastLevel, { start: number; end: number }> = {
  light: { start: 14, end: 45 },
  medium_light: { start: 10, end: 40 },
  medium: { start: 7, end: 30 },
  medium_dark: { start: 5, end: 25 },
  dark: { start: 3, end: 20 },
};

/** "Starting-grind predictor": what a sample counts for by how it tasted. */
export const TASTE_WEIGHTS = { balanced: 1, untasted: 0.5, other: 0.2 };

/**
 * "Guided espresso": how far the flow of a grinder that can do no better has to move, as a share of
 * what it was, before the beans count as aged. Shots of one recipe vary by less.
 */
export const DRIFT_SHARE = 0.15;

/** "Drift in words": the brews a line needs, and the standard errors its slope has to be clear of. */
export const TREND_LEAST_BREWS = 5;
export const TREND_LEAST_ERRORS = 2;

/** "Caffeine": the share of the caffeine that a brewer of the Custom archetype gets out. */
export const CUSTOM_EXTRACTION = 0.8;

/** "The day": the share of the daily limit from which a day is near it. */
export const NEAR_LIMIT_SHARE = 0.8;

/** "The curve": how long after bedtime it ends. */
export const CURVE_HOURS_AFTER_BEDTIME = 2;

/** docs/spec.md, "Starting recipes": what a brewer without defaults of its own starts from. */
export const STARTING_RECIPES: Record<
  Archetype,
  { doseGrams: number; ratio: number; waterTempC: number | null }
> = {
  espresso: { doseGrams: 18, ratio: 2, waterTempC: 93 },
  pour_over: { doseGrams: 15, ratio: 16, waterTempC: 94 },
  immersion: { doseGrams: 15, ratio: 15, waterTempC: 94 },
  stovetop: { doseGrams: 15, ratio: 10, waterTempC: null },
  custom: { doseGrams: 15, ratio: 16, waterTempC: 94 },
};
