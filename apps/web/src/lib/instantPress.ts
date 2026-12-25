import { type MouseEvent, type PointerEvent, useRef } from 'react';
import { allowSound } from './sound';

/** Water on the glass, or a finger that bounces, lands twice. Nobody means two presses this close. */
const BOUNCE_MS = 300;
/** A press's `click` follows its release within this. */
const CLICK_MS = 500;

/**
 * Handlers for buttons that act as the finger lands. A `click` needs the finger to lift where it
 * landed, which a wet one slides off, and a fold in the middle takes away; the time that counts is
 * the landing too. A click with no press before it, from a keyboard or a screen reader, acts as well.
 *
 * The buttons of one group share this, so a bounce that lands on the button that has just appeared
 * does nothing either. `now` makes the handlers, and its `onPress` gets the event that did it.
 *
 * `later` is for a button of the same group that should not act on a mere touch, such as Reset. It
 * takes a whole click, and none that began as a press of another: the button can appear under a finger that is
 * still down on another.
 */
export function useInstantPress() {
  const pressedAt = useRef(Number.NEGATIVE_INFINITY);
  const clickUntil = useRef(Number.NEGATIVE_INFINITY);
  const held = useRef(false);
  const began = useRef(false);

  /** Whether a click is only the end of a press that has acted. One from a key has no detail. */
  const ofPress = (event: MouseEvent) =>
    event.detail > 0 && (held.current || performance.now() < clickUntil.current);

  const now = (onPress: (event: { timeStamp: number }) => void) => {
    const press = (event: { timeStamp: number }) => {
      const at = performance.now();
      if (at - pressedAt.current < BOUNCE_MS) return;
      pressedAt.current = at;
      onPress(event);
    };
    const release = () => {
      held.current = false;
      clickUntil.current = performance.now() + CLICK_MS;
      allowSound();
    };
    return {
      onPointerDown: (event: PointerEvent) => {
        if (event.button !== 0) return;
        held.current = true;
        // So the release comes here wherever the finger or mouse is by then.
        event.currentTarget.setPointerCapture?.(event.pointerId);
        press(event);
      },
      onPointerUp: release,
      onPointerCancel: release,
      // The button is gone, as when another tab paused the timer.
      onLostPointerCapture: () => held.current && release(),
      onClick: (event: MouseEvent) => {
        allowSound();
        if (ofPress(event)) return;
        press(event);
      },
      onContextMenu: (event: MouseEvent) => event.preventDefault(),
    };
  };

  const later = (onPress: () => void) => ({
    onPointerDown: () => {
      began.current = performance.now() - pressedAt.current >= BOUNCE_MS;
    },
    onClick: (event: MouseEvent) => {
      const own = began.current || !ofPress(event);
      began.current = false;
      if (own) onPress();
    },
  });

  return { now, later };
}
