/**
 * Seeds for a simulation that is divided into tests of its own, so that each stays far below the
 * time limit on a busy machine: `seedParts(13, 3)` is 1300, 1301 and 1302.
 */
export const seedParts = (seed: number, parts: number) =>
  Array.from({ length: parts }, (_, part) => seed * 100 + part);

/** Random inputs for tests that must fail the same way every time: mulberry32 from a fixed seed. */
export function seededRandom(seed: number) {
  let state = seed;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  /** A whole number from `min` to `max`, both included. */
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  return {
    next,
    int,
    chance: (probability: number) => next() < probability,
    pick: <T>(values: readonly T[]): T => values[int(0, values.length - 1)]!,
  };
}
