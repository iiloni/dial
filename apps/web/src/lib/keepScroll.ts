import { layoutSettling } from './layout';

/**
 * Follows how far everything inside `root` is scrolled, and returns what puts it back after the
 * layout has changed. Reading it just before the change would be too late: on its way a fold gives
 * the old layout sizes that leave less to scroll, and the browser cuts the scroll to that.
 */
export function followScroll(root: HTMLElement) {
  const places = new Map<Element, { top: number; left: number }>();
  const note = ({ target }: Event) => {
    if (!(target instanceof Element)) return;
    const { scrollTop: top, scrollLeft: left } = target;
    // Such a cut always lands at the end.
    const atEnd = top >= target.scrollHeight - target.clientHeight - 1;
    if (!layoutSettling() || !atEnd) places.set(target, { top, left });
  };
  root.addEventListener('scroll', note, { capture: true, passive: true });
  return {
    restore: () => {
      for (const [element, place] of places) {
        if (root.contains(element)) element.scrollTo({ ...place, behavior: 'instant' });
        else places.delete(element);
      }
    },
    stop: () => root.removeEventListener('scroll', note, { capture: true }),
  };
}
