const root = () => getComputedStyle(document.documentElement);

/** The font size of the page as it is drawn, in CSS pixels. */
const drawnFontSize = () => Number.parseFloat(root().fontSize) || 16;

/** A length in `rem` as CSS pixels, at whatever font size the browser is set to. */
export function remInPixels(rem: number) {
  // Not the root's font size, which Android's text zoom enlarges while a `rem` stays as it is.
  return rem * (Number.parseFloat(root().getPropertyValue('--rem')) || drawnFontSize());
}

/**
 * How much larger than its size in CSS all text is drawn: Android's font size, which leaves every
 * length alone. 1 in a browser, whose own font size setting changes the `rem`.
 */
export function textZoom() {
  return Math.round((1000 * drawnFontSize()) / remInPixels(1)) / 1000;
}
