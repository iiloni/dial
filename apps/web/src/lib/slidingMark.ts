import { animate, useMotionValue, useReducedMotion } from 'motion/react';
import { type RefObject, useLayoutEffect, useRef } from 'react';
import { springs } from './motion';

/**
 * The mark under the chosen one in a row of choices, as Throw's `SegmentedChoice` has it: one
 * element that springs to the chosen button's measured place, so it slides wherever the row sits.
 * The buttons are the row's `[data-segment]` elements.
 */
export function useSlidingMark(row: RefObject<HTMLElement | null>, index: number) {
  const x = useMotionValue(0);
  const width = useMotionValue(0);
  const placed = useRef(false);
  const reducedMotion = useReducedMotion();
  const chosen = useRef(index);
  chosen.current = index;

  // Sprung when the choice changes, at once otherwise.
  const place = useRef((_at: number, _spring: boolean) => {});
  place.current = (at: number, spring: boolean) => {
    const button = row.current?.querySelectorAll<HTMLElement>('[data-segment]')[at];
    if (!button) return;
    if (spring && placed.current && !reducedMotion) {
      animate(x, button.offsetLeft, springs.snappy);
      animate(width, button.offsetWidth, springs.snappy);
    } else {
      x.jump(button.offsetLeft);
      width.jump(button.offsetWidth);
    }
    placed.current = true;
  };

  useLayoutEffect(() => {
    place.current(index, true);
  }, [index]);

  // A row resized (a window drag, a font load) moves the mark with it, not after it. One observer
  // for the row's life: a new one reports at once, which would cut a slide short.
  useLayoutEffect(() => {
    const element = row.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    let first = true;
    const observer = new ResizeObserver(() => {
      if (first) first = false;
      else place.current(chosen.current, false);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [row]);

  return { x, width };
}
