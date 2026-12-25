/** A length in `rem` as CSS pixels, at whatever font size the browser is set to. */
export function remInPixels(rem: number) {
  return rem * (Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16);
}
