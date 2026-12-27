import { animate } from 'motion/react';
import type { PointerEvent } from 'react';
import { springs } from './motion';

const PRESSED_SCALE = 0.97;
/** A finger that has moved this far scrolls or swipes, before the browser says so. */
const MOVED_PX = 8;

/**
 * Shrinks what a finger or the mouse is on, until it lifts or moves away. By hand rather than with
 * `whileTap`, which stays pressed through a swipe between pages and gives each row of a long list a
 * motion component to mount.
 *
 * `data-pressed` stays until it has its full size again: see `PressButton`.
 */
export function press({ currentTarget, button, pointerId, clientX, clientY }: PointerEvent) {
  if (!(currentTarget instanceof HTMLElement) || button !== 0) return;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const element = currentTarget;
  const token = String(performance.now());
  element.dataset.pressed = token;
  animate(element, { scale: PRESSED_SCALE }, springs.snappy);

  const listening = new AbortController();
  const letGo = () => {
    listening.abort();
    void animate(element, { scale: 1 }, springs.snappy).then(() => {
      // Pressed again meanwhile.
      if (element.dataset.pressed === token) delete element.dataset.pressed;
    });
  };
  const options = { signal: listening.signal, capture: true, passive: true };
  const lift = (event: globalThis.PointerEvent) => event.pointerId === pointerId && letGo();
  window.addEventListener('pointerup', lift, options);
  window.addEventListener('pointercancel', lift, options);
  window.addEventListener(
    'pointermove',
    (event) => {
      if (event.pointerId !== pointerId) return;
      // A mouse that was let go outside the window says so only as it comes back.
      const isUp = event.pointerType === 'mouse' && event.buttons === 0;
      if (isUp || Math.hypot(event.clientX - clientX, event.clientY - clientY) > MOVED_PX) letGo();
    },
    options,
  );
}
