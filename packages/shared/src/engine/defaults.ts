import type { RoastLevel } from '../lists';

/**
 * Every number docs/algorithms.md marks **(default)**: a starting point the owner did not decide.
 * Changing one needs no migration, only the same change in that page.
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
