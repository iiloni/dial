import { type MotionValue, motionValue, useMotionValue, useReducedMotion } from 'motion/react';
import { createContext, use, useLayoutEffect, useRef } from 'react';
import { openedDetail } from './detailView';
import {
  DETAIL_MIN,
  dockInlineSpace,
  GUTTER,
  LIST_MIN,
  onBeforeLayoutChange,
  pageSize,
  useLayoutMode,
  type Viewport,
} from './layout';
import { afterPaint, animateSteadySpring, springs, stopSteady } from './motion';
import { createStore } from './store';

/** The widest a page gets (`max-w-7xl`), which its header's corners keep to. */
export const PAGE_MAX = 1280;

/** How wide the page may be beside a detail, in CSS pixels, out of the `space` beside the dock. */
export function listWidthLimits(space: number) {
  const max = Math.max(LIST_MIN, Math.min(space * 0.7, space - GUTTER - DETAIL_MIN));
  const min = Math.min(max, Math.max(LIST_MIN, space * 0.25));
  return { min, max };
}

/** The page and the pane share the space evenly where both have room. */
export function listWidthFor(space: number) {
  const { min, max } = listWidthLimits(space);
  return Math.round(Math.min(max, Math.max(min, space / 2)));
}

/**
 * How far the pane has slid in from the right edge: 0 off screen, 1 in place. Fixed UI over
 * the page follows it through `--detail-pane`.
 */
export const paneReveal = motionValue(0);

/**
 * The page's size as it is, where `useLayoutMode` waits for it to rest. A store, so that a new
 * layout is drawn at the size it was chosen for, not at the one before it.
 */
const viewport = createStore<Viewport>(pageSize());

function updateViewport() {
  const next = pageSize();
  const now = viewport.get();
  if (now.width !== next.width || now.height !== next.height) viewport.set(next);
}

function useViewport(): Viewport {
  useLayoutEffect(() => {
    let frame = 0;
    const resize = () => {
      updateViewport();
      // The root's client size stays within the screen while mobile innerWidth can briefly
      // include content from before a fold. Recheck after that content paints too.
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(updateViewport);
    };
    updateViewport();
    window.addEventListener('resize', resize);
    const stop = onBeforeLayoutChange(updateViewport);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize);
    observer?.observe(document.documentElement);
    return () => {
      window.removeEventListener('resize', resize);
      stop();
      observer?.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);
  return viewport.use();
}

export type DetailLayout = {
  /** The screen is wide enough to show a detail beside the page. */
  split: boolean;
  /** Something is open beside the page, which is narrowed for it. */
  shown: boolean;
  /** The page's width beside the detail. */
  listWidth: number;
  /** The pane's width, gutter included. */
  detailWidth: number;
  /** The page column's width with no pane beside it. */
  space: number;
};

/**
 * Where the page and the detail pane sit, beside a dock that takes `dockRem` on the left.
 * Publishes the pane's width as `--detail-pane`, which fixed UI over the page (the header, the dock) leaves
 * free on the right, following the pane as it slides. Called once, by the shell.
 */
export function useDetailLayout(): DetailLayout {
  const { width: pageWidth } = useViewport();
  const open = openedDetail.use() !== null;
  const { split } = useLayoutMode();
  const space = pageWidth - dockInlineSpace();
  const listWidth = listWidthFor(space);
  const detailWidth = space - listWidth;
  const shown = split && open;
  const reducedMotion = useReducedMotion();
  const wasSplit = useRef<boolean | null>(null);
  useLayoutEffect(() => {
    const target = shown ? 1 : 0;
    // One that is open as the app starts, or was a sheet until a phone unfolded, is there already.
    const placed = wasSplit.current !== split;
    wasSplit.current = split;
    if (placed || reducedMotion || paneReveal.get() === target) {
      stopSteady(paneReveal);
      paneReveal.jump(target);
      return;
    }
    // Mounting the pane takes the first frame; keep that work out of the spring's time.
    const cancel = afterPaint(() => {
      void animateSteadySpring(paneReveal, target, springs.pane);
    });
    return () => {
      cancel();
      stopSteady(paneReveal);
    };
  }, [shown, split, reducedMotion]);
  const width = split ? detailWidth : 0;
  useLayoutEffect(() => {
    const root = document.documentElement;
    const update = () =>
      root.style.setProperty('--detail-pane', `${Math.round(width * paneReveal.get())}px`);
    update();
    const stop = paneReveal.on('change', update);
    return () => {
      stop();
      root.style.removeProperty('--detail-pane');
    };
  }, [width]);
  // The pane covers the inset at the right edge, so the page beside it has none.
  useLayoutEffect(() => {
    if (!shown) return;
    const { style } = document.documentElement;
    style.setProperty('--page-safe-right', '0px');
    return () => void style.removeProperty('--page-safe-right');
  }, [shown]);
  return { split, shown, listWidth, detailWidth, space };
}

/**
 * The page column as the shell lays it out: `space` wide with the pane out, `covered` narrower
 * with it in, and whether it is in (`shown`), when the column has taken that width.
 */
export type PaneGeometry = { space: number; covered: number; shown: boolean };

export const PaneGeometryContext = createContext<PaneGeometry | null>(null);

/** The shell's page column, or null outside the shell (as in tests). */
export function usePaneGeometry() {
  return use(PaneGeometryContext);
}

/** Where a page's box starts in a column `width` wide, and how wide it is. */
export type PageBox = (width: number) => { left: number; width: number };

/** A page up to `maxWidth` wide, centred in the column. */
export function centeredBox(maxWidth: number): PageBox {
  return (width) => {
    const box = Math.min(maxWidth, width);
    return { left: Math.max(0, (width - box) / 2), width: box };
  };
}

/**
 * The page column takes its new width at once as the pane opens or closes, so the page lays out
 * once (Catch's split view). That alone would move a centred page to its new gutter in one step,
 * and narrow it in one step where the column gets narrower than the page. This is how far the
 * page's box is drawn from where it is laid out while the pane is `reveal` of the way in: it
 * crosses evenly from where it rests with the pane out to where it rests with it in, over the
 * whole of the pane's slide, `width` wide on the way. Null at rest, where nothing is moved.
 *
 * It is a function of the pane's reveal alone, so a reversal half way turns back without a jump,
 * and its right edge never passes the pane's, which is just as linear between two places where
 * it does not. Centering in what the pane leaves would run out of gutter while the pane is still
 * coming, packing the page's whole move into the fastest stretch of an opening slide.
 */
export function pageGlideAt(geometry: PaneGeometry, box: PageBox, reveal: number) {
  const { space, covered, shown } = geometry;
  if (covered <= 0 || reveal === (shown ? 1 : 0)) return null;
  const out = box(space);
  const inside = box(space - covered);
  const rest = shown ? inside : out;
  const left = out.left + (inside.left - out.left) * reveal;
  const width = out.width + (inside.width - out.width) * reveal;
  return { x: left - rest.left, width };
}

/** The box of the fixed header's row, which its corners keep to. */
const HEADER_BOX = centeredBox(PAGE_MAX);

/**
 * The same for what sits at the left of the page's fixed header, whose row centres itself in what
 * the pane leaves of the column frame by frame (`--detail-pane`): the offset from there to where
 * the row crosses evenly from one resting place to the other.
 */
export function headerGlideAt({ space, covered }: PaneGeometry, reveal: number) {
  if (covered <= 0) return 0;
  const natural = HEADER_BOX(space - Math.round(covered * reveal)).left;
  const out = HEADER_BOX(space).left;
  return out + (HEADER_BOX(space - covered).left - out) * reveal - natural;
}

/** Keeps what sits at the left of the header over the page's edge while the pane slides. */
export function useHeaderGutterShift(): MotionValue<number> {
  const geometry = usePaneGeometry();
  const shift = useMotionValue(0);
  useLayoutEffect(() => {
    const update = () => shift.set(geometry ? headerGlideAt(geometry, paneReveal.get()) : 0);
    update();
    return paneReveal.on('change', update);
  }, [geometry, shift]);
  return shift;
}
