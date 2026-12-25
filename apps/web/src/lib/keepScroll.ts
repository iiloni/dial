import { layoutSettling } from './layout';

/** What stands at the top edge of a scrolled box, and how far from it. */
type Place = { top: number; left: number; anchor: Element | null; offset: number };

/**
 * Follows what is in sight of everything that scrolls inside `root`, and returns what puts it back
 * after the layout has changed. Other widths wrap the text above to another height, so a number of
 * pixels would lead to something else. Looking just before the change would be too late: on its way
 * a fold gives the old layout sizes that leave less to scroll, and the browser cuts the scroll.
 */
export function followScroll(root: HTMLElement) {
  const places = new Map<Element, Place>();
  let frame = 0;
  const note = ({ target }: Event) => {
    if (target instanceof Element && !layoutSettling()) places.set(target, placeOf(target));
  };
  root.addEventListener('scroll', note, { capture: true, passive: true });
  const putBack = (kept: Array<[Element, Place]>) => {
    for (const [scroller, place] of kept) {
      if (root.contains(scroller)) scrollToPlace(scroller, place);
      else places.delete(scroller);
    }
  };
  return {
    restore: () => {
      const kept = [...places];
      putBack(kept);
      // Once more when the widths that follow the page's size have caught up with it.
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => putBack(kept));
    },
    stop: () => {
      cancelAnimationFrame(frame);
      root.removeEventListener('scroll', note, { capture: true });
    },
  };
}

function placeOf(scroller: Element): Place {
  const { scrollTop: top, scrollLeft: left } = scroller;
  const edge = scroller.getBoundingClientRect().top;
  let anchor: Element | null = null;
  let offset = 0;
  // The smallest thing across the edge, or the first one below it.
  for (let within = scroller; top > 0 && offset <= 0; ) {
    const next = [...within.children].find((child) => {
      const box = child.getBoundingClientRect();
      return box.height > 0 && box.bottom > edge;
    });
    if (!next) break;
    anchor = next;
    offset = next.getBoundingClientRect().top - edge;
    within = next;
  }
  return { top, left, anchor, offset };
}

function scrollToPlace(scroller: Element, { top, left, anchor, offset }: Place) {
  const moved =
    anchor && scroller.contains(anchor)
      ? anchor.getBoundingClientRect().top - scroller.getBoundingClientRect().top - offset
      : top - scroller.scrollTop;
  scroller.scrollTo({ top: scroller.scrollTop + moved, left, behavior: 'instant' });
}
