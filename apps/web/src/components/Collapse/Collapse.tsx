import {
  type AnimationPlaybackControls,
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
} from 'motion/react';
import {
  type ReactNode,
  type RefObject,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { curves, springs } from '@/lib/motion';

/** How far content settles as it arrives, as Catch's entries do. */
const SETTLE = 10;
/** Leaving content clears out quickly, so the height closes on an empty space. */
const leave = { duration: 0.16, ease: curves.enter.ease };

/**
 * Shows or hides its content in place, after Throw's. Opening grows the height on the pane spring
 * while the content settles in; closing fades the content first and then closes the height. A
 * change takes over from wherever the last one had got to, and reduced motion switches at once.
 *
 * Closed content is not there at all, unlike in Throw: a list has one of these on every card. Keep
 * what is typed in it outside. While it closes it can't be reached any more.
 *
 * It has no room of its own when closed, so put the space or the line above the content inside,
 * and not as the `gap` or `divide-y` of what it stands in.
 */
export function Collapse({
  open,
  id,
  keepInSight,
  children,
}: {
  open: boolean;
  id?: string;
  /** Scrolled into view as the content grows, where that is often out of sight, as in a sheet. */
  keepInSight?: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  const reducedMotion = useReducedMotion();
  const content = useRef<HTMLDivElement>(null);
  const height = useMotionValue(0);
  const opacity = useMotionValue(open ? 1 : 0);
  const y = useMotionValue(open ? 0 : SETTLE);
  // Moving starts in the same render as the change, so closing content is not gone early.
  const [target, setTarget] = useState(open);
  const [moving, setMoving] = useState(false);
  if (target !== open) {
    setTarget(open);
    setMoving(!reducedMotion);
  }
  const growing = useRef<{ to: number; controls: AnimationPlaybackControls } | null>(null);
  const handled = useRef(open);
  /** Until the user scrolls or presses something meanwhile. */
  const following = useRef(false);
  const follow = useCallback(() => {
    if (following.current) keepInSight?.current?.scrollIntoView({ block: 'nearest' });
  }, [keepInSight]);
  /** Not for one that is open from the start. */
  const mounted = useRef(false);

  const grow = useCallback(
    (to: number) => {
      growing.current?.controls.stop();
      growing.current = {
        to,
        controls: animate(height, to, {
          ...springs.pane,
          onUpdate: follow,
          onComplete: () => {
            growing.current = null;
            setMoving(false);
          },
        }),
      };
    },
    [height, follow],
  );

  // Before the effect that starts to grow.
  useLayoutEffect(() => {
    if (!open || !keepInSight) return;
    following.current = true;
    const listening = new AbortController();
    const letGo = () => {
      following.current = false;
      listening.abort();
    };
    const options = { capture: true, passive: true, signal: listening.signal };
    for (const type of ['wheel', 'touchmove', 'pointerdown'])
      window.addEventListener(type, letGo, options);
    return () => listening.abort();
  }, [open, keepInSight]);

  // While open the height tracks the content: at rest, so a close starts from the right
  // place, and while growing, so content that lays out late is not cut short.
  useLayoutEffect(() => {
    const element = content.current;
    if (!open || !element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      const to = element.offsetHeight;
      if (!growing.current) height.set(to);
      else if (growing.current.to !== to) grow(to);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [open, height, grow]);

  useLayoutEffect(() => {
    if (handled.current === open) return;
    handled.current = open;
    if (reducedMotion) {
      height.set(open ? (content.current?.offsetHeight ?? 0) : 0);
      opacity.set(open ? 1 : 0);
      y.set(open ? 0 : SETTLE);
      setMoving(false);
      return;
    }
    const controls: AnimationPlaybackControls[] = [];
    if (open) {
      // From fully closed the room opens a moment ahead of the content settling into it.
      const delay = height.get() < 1 ? 0.06 : 0;
      grow(content.current?.offsetHeight ?? 0);
      controls.push(
        animate(opacity, 1, { ...curves.enter, delay }),
        animate(y, 0, { ...curves.enter, delay }),
      );
    } else {
      growing.current?.controls.stop();
      growing.current = null;
      controls.push(
        animate(opacity, 0, leave),
        animate(y, SETTLE, leave),
        animate(height, 0, {
          ...springs.pane,
          delay: opacity.get() > 0.5 ? 0.1 : 0,
          onComplete: () => setMoving(false),
        }),
      );
    }
    return () => {
      for (const control of controls) control.stop();
    };
  }, [open, height, opacity, y, grow, reducedMotion]);

  // The last step of the height is laid out only now.
  const atRest = !moving;
  useLayoutEffect(() => {
    if (open && atRest && mounted.current) follow();
    mounted.current = true;
  }, [open, atRest, follow]);

  useLayoutEffect(() => () => growing.current?.controls.stop(), []);

  if (!open && atRest) return null;
  return (
    <motion.div
      id={id}
      // Content on its way out can no longer be reached.
      inert={!open}
      data-collapse={open ? (atRest ? 'open' : 'opening') : 'closing'}
      // `clip` is not a scroll container, so scrolling a field into view cannot scroll it.
      style={
        open && atRest ? { height: 'auto', overflow: 'visible' } : { height, overflow: 'clip' }
      }
    >
      <motion.div ref={content} style={{ opacity, y }} className="flow-root">
        {children}
      </motion.div>
    </motion.div>
  );
}
