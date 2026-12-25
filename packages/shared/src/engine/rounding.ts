/** Removes floating-point noise, so 4.35 on a 0.1 scale counts as the half it is on paper. */
export function fix6(x: number) {
  return Number(x.toFixed(6));
}

/** Rounds half up to `digits` decimals (docs/algorithms.md, "Rounding"). */
export function roundTo(x: number, digits: number) {
  const scale = 10 ** digits;
  return Math.floor(fix6(x * scale) + 0.5) / scale;
}
