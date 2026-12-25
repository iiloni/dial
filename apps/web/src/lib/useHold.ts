import { type PointerEvent, useEffect, useRef } from 'react';
import { haptics } from './haptics';
import { HOLD_MS, LONG_PRESS_TOLERANCE } from './longPress';

/**
 * A button that does one thing when tapped and another when held. Holding is only a shortcut:
 * something else in sight has to do the same, for a keyboard and for anyone who can't hold.
 */
export function useHold(onTap: () => void, onHold: () => void) {
  const press = useRef<{ x: number; y: number; timer: number } | null>(null);
  const held = useRef(false);
  const stop = () => {
    window.clearTimeout(press.current?.timer);
    press.current = null;
  };
  useEffect(() => () => window.clearTimeout(press.current?.timer), []);
  return {
    onPointerDown: ({ button, clientX: x, clientY: y }: PointerEvent) => {
      stop();
      held.current = false;
      if (button !== 0) return;
      const timer = window.setTimeout(() => {
        press.current = null;
        held.current = true;
        haptics.longPress();
        onHold();
      }, HOLD_MS);
      press.current = { x, y, timer };
    },
    onPointerMove: ({ clientX, clientY }: PointerEvent) => {
      if (!press.current) return;
      const { x, y } = press.current;
      if (Math.hypot(clientX - x, clientY - y) > LONG_PRESS_TOLERANCE) stop();
    },
    onPointerUp: stop,
    onPointerLeave: stop,
    onPointerCancel: stop,
    // Android opens one on a hold, over what the hold opened.
    onContextMenu: (event: { preventDefault: () => void }) => event.preventDefault(),
    onClick: ({ detail }: { detail: number }) => {
      // Letting go of a held button is not a tap too. A key press has no detail.
      if (held.current && detail > 0) {
        held.current = false;
        return;
      }
      onTap();
    },
  };
}
