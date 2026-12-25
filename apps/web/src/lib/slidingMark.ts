import { animate, useMotionValue, useReducedMotion } from 'motion/react';
import { type RefObject, useLayoutEffect, useRef } from 'react';
import { springs } from './motion';

/**
 * The mark under the chosen one in a row of choices, as Throw's `SegmentedChoice` has it: one
 * element that springs to the chosen button's measured place, so it slides wherever the row sits.
 * The buttons are the row's `[data-segment]` elements.
 */
export function useSlidingMark(row: RefObject<HTMLElement | null>, index: number, count: number) {
  const x = useMotionValue(0);
  const width = useMotionValue(0);
  const reducedMotion = useReducedMotion();
  /** Where the mark is or is heading. */
  const placed = useRef<{ left: number; width: number } | null>(null);

  // Sprung when the choice changes, at once otherwise.
  const place = useRef((_spring: boolean) => {});
  place.current = (spring: boolean) => {
    const button = row.current?.querySelectorAll<HTMLElement>('[data-segment]')[index];
    if (!button) return;
    const next = { left: button.offsetLeft, width: button.offsetWidth };
    if (next.left === placed.current?.left && next.width === placed.current.width) return;
    if (spring && placed.current && !reducedMotion) {
      animate(x, next.left, springs.snappy);
      animate(width, next.width, springs.snappy);
    } else {
      x.jump(next.left);
      width.jump(next.width);
    }
    placed.current = next;
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: Slides as the choice changes.
  useLayoutEffect(() => {
    place.current(true);
  }, [index]);

  // A window dragged, a font loaded or a choice added moves the mark with its button, not after it.
  // An observer reports at once when it starts, which finds the mark where it belongs.
  // biome-ignore lint/correctness/useExhaustiveDependencies: Another `count` has other buttons.
  useLayoutEffect(() => {
    const element = row.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => place.current(false));
    observer.observe(element);
    for (const button of element.querySelectorAll('[data-segment]')) observer.observe(button);
    return () => observer.disconnect();
  }, [row, count]);

  return { x, width };
}
