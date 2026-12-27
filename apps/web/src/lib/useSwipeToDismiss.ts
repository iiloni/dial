import { animate, type MotionValue, useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { haptics } from './haptics';
import { springs } from './motion';

/** Finger travel past this distance dismisses the surface on release. */
const DISMISS_DISTANCE = 110;
/** The surface stays within this distance of its resting position. */
export const MAX_DRAG = 180;
/** How far a finger moves before the gesture decides what it is. */
const SLOP = 8;
/** A finger held still this long (ms) before it lifts has stopped: its last speed is no fling. */
const FLING_MS = 100;

/**
 * Pulls a surface down from anywhere in it while its content is at the top, and closes it. After
 * Bounce's, without its pull up at the bottom. What a touch is gets decided once, as it starts to
 * move: a scroll that reaches the top, or a sideways swipe, never turns into a pull.
 *
 * It listens to the surface itself and not to a grip. Chromium hands a touch to an element near
 * the finger that listens for taps, and React gives every portal's container such listeners, so
 * a grip beside an open view (`DetailHost`) never hears of the finger on it.
 *
 * Give the surface the ref this returns, and `dragY` as its `y`.
 */
export function useSwipeToDismiss({
  dragY,
  onDismiss,
  enabled,
  scrollElement,
}: {
  /** A string while the surface is still sliding in by percent, when it can't be pulled. */
  dragY: MotionValue<number> | MotionValue<number | string>;
  onDismiss: () => void;
  enabled: boolean;
  /** What scrolls the content when nothing inside the surface does, such as the document. */
  scrollElement?: Element;
}) {
  // A surface can mount after this hook's first effect has run, as a portal's does.
  const [element, setElement] = useState<HTMLElement | null>(null);
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    if (!element || !enabled) return;
    let start: { x: number; y: number; target: EventTarget | null } | null = null;
    let dragging = false;
    /** Where the surface was when the pull took it over, as on its way back from the last one. */
    let base = 0;
    let armed = false;
    let dismissed = false;
    let lastY = 0;
    let lastTime = 0;
    let velocity = 0;

    function settle() {
      dragging = false;
      if (reducedMotion) dragY.set(0);
      else animate(dragY as MotionValue<number>, 0, springs.snappy);
    }

    function onStart(event: TouchEvent) {
      const touch = event.touches[0];
      // A second finger ends the pull.
      if (dragging) settle();
      start = null;
      if (dismissed || !touch || event.touches.length !== 1 || touchOwnedElsewhere(event)) return;
      start = { x: touch.clientX, y: touch.clientY, target: event.target };
      armed = false;
      velocity = 0;
      lastY = touch.clientY;
      lastTime = event.timeStamp;
    }

    function onMove(event: TouchEvent) {
      const touch = event.touches[0];
      if (!start || !touch || !element) return;
      const down = touch.clientY - start.y;
      if (!dragging) {
        const across = Math.abs(touch.clientX - start.x);
        if (Math.abs(down) < SLOP && across < SLOP) return;
        const from = Number.parseFloat(String(dragY.get()));
        const slidingIn = typeof dragY.get() === 'string' && from !== 0;
        if (
          across >= down ||
          slidingIn ||
          // Held until it marked some text.
          window.getSelection()?.isCollapsed === false ||
          !isAtTop(start.target, element, scrollElement)
        ) {
          start = null;
          return;
        }
        dragging = true;
        base = Math.max(0, from);
        dragY.stop();
        // Finishes a number that is being typed, as a tap on Close does, and puts the keyboard away.
        if (document.activeElement instanceof HTMLElement && isField(document.activeElement))
          document.activeElement.blur();
      }
      if (event.cancelable) event.preventDefault();
      velocity = (touch.clientY - lastY) / Math.max(1, event.timeStamp - lastTime);
      lastY = touch.clientY;
      lastTime = event.timeStamp;
      // The surface follows the finger less than all the way, and then stops.
      const distance = Math.max(0, down - SLOP);
      dragY.set(Math.min(base + distance * 0.75, MAX_DRAG));
      const past = distance > DISMISS_DISTANCE;
      if (past !== armed) {
        armed = past;
        if (past) haptics.threshold();
      }
    }

    function onEnd(event: TouchEvent) {
      start = null;
      if (!dragging) return;
      const flung =
        event.timeStamp - lastTime < FLING_MS && Number(dragY.get()) >= 24 && velocity > 0.6;
      if (event.type === 'touchcancel' || !(armed || flung)) {
        settle();
        return;
      }
      dragging = false;
      // Once: a second one while the page changes would go back twice.
      dismissed = true;
      if (!armed) haptics.threshold();
      onDismissRef.current();
    }

    element.addEventListener('touchstart', onStart, { passive: true });
    element.addEventListener('touchmove', onMove, { passive: false });
    element.addEventListener('touchend', onEnd);
    element.addEventListener('touchcancel', onEnd);
    return () => {
      element.removeEventListener('touchstart', onStart);
      element.removeEventListener('touchmove', onMove);
      element.removeEventListener('touchend', onEnd);
      element.removeEventListener('touchcancel', onEnd);
      // A fold in the middle of a pull. A surface that is closing is on its way out already.
      if (dragging && element.isConnected && element.dataset.state !== 'closed') settle();
    };
  }, [dragY, element, enabled, scrollElement, reducedMotion]);

  return setElement;
}

/** Whether nothing between a touch and the surface, nor what scrolls around it, has scrolled down. */
function isAtTop(target: EventTarget | null, surface: Element, around?: Element) {
  if (around && around.scrollTop > 1) return false;
  let node = target instanceof Element ? target : null;
  for (; node; node = node.parentElement) {
    if (node.scrollTop > 1 && /auto|scroll/.test(getComputedStyle(node).overflowY)) return false;
    if (node === surface) break;
  }
  return true;
}

const FIELD = 'input, textarea, select, [contenteditable="true"]';
const isField = (element: Element) => element.matches(FIELD);

/** What opens over a surface and takes its touches, the one that closes it included. */
const OVERLAY =
  '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [data-blocks-pull]';

/**
 * Whether a touch belongs to something other than a pull: to what is open over the surface, to a
 * field, or to a control with drags or holds of its own. One that has them says so with
 * `touch-action: none` or `data-no-pull`.
 */
export function touchOwnedElsewhere({ target, currentTarget }: TouchEvent) {
  const surface = currentTarget instanceof Element ? currentTarget : null;
  for (const overlay of document.querySelectorAll(OVERLAY))
    if (!overlay.contains(surface)) return true;
  if (!(target instanceof Element)) return false;
  if (target.closest(`[inert], [data-no-pull], ${FIELD}`)) return true;
  for (let node: Element | null = target; node && node !== surface; node = node.parentElement)
    if (getComputedStyle(node).touchAction === 'none') return true;
  return false;
}
