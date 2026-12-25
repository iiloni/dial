/** A touch that moves less than this is still a press, not a slide. */
export const LONG_PRESS_TOLERANCE = 8;

/** Holding this long is a long press: the dock's menu opens, a stepper starts to repeat. */
export const HOLD_MS = 380;

/** Stops the click that ends a press that already did something from doing it again. */
export function swallowNextClick() {
  const swallow = (event: Event) => {
    event.preventDefault();
    event.stopPropagation();
  };
  window.addEventListener('click', swallow, { capture: true, once: true });
  window.setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 300);
}
