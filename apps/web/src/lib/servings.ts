import { fix6 } from '@dial/shared/engine/rounding';

/** The most a drink can count for (`servingsSchema`). */
export const SERVINGS_MAX = 20;

/** Quarters up to one, and whole ones from there (docs/spec.md, "Brew logger"). */
export function nextServings(from: number, direction: 1 | -1) {
  const step = (direction > 0 ? from < 1 : from <= 1) ? 0.25 : 1;
  // From a typed 0.3 or 1.5 it goes to the next one on the way, not to 0.55 or 2.5.
  const steps = fix6(from / step);
  return (direction > 0 ? Math.floor(steps) + 1 : Math.ceil(steps) - 1) * step;
}
