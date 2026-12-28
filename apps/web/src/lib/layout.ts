import { useEffect } from 'react';
import { remInPixels, textZoom } from './rem';
import { createStore } from './store';

/**
 * How the app lays itself out, from the size of its page alone (ADR 0005): never from the device,
 * its posture or `screen`, which foldables report differently or not at all. This is the one place
 * that decides, so everything changes together, once, when a phone folds.
 */
export type LayoutMode = {
  /** What is open stands in a pane beside the page rather than in a sheet over it. */
  split: boolean;
  /** The dock stands at the left edge: on a desktop, and on a phone on its side. */
  side: boolean;
  /** Little height to spare: titles stay in the header's row and the dock is lower. */
  short: boolean;
};

export type Viewport = { width: number; height: number };

/** The page keeps room for a column of rows, and the open view for comfortable lines. */
export const LIST_MIN = 280;
export const DETAIL_MIN = 340;
/** Space between the page and the pane. */
export const GUTTER = 24;
/** Both panes at their narrowest. An unfolded iPhone Duo held upright is 669 px wide. */
const SPLIT_WIDTH = LIST_MIN + GUTTER + DETAIL_MIN;
/** Below this a page is a phone on its side: too short for two panes, or for a dock at the bottom. */
const FLAT_HEIGHT = 480;
/** Below this a large title would push the content of a folded iPhone Duo off its page. */
const SHORT_HEIGHT = 640;
/** Tailwind's `md`, and where a phone on its side has room for the dock beside the page. */
const DESKTOP_REM = 48;
const SIDE_WIDTH = 560;

/**
 * `insets` is how much of the height the system's bars cover. A larger font needs more room for
 * two panes and for a large title, so those limits grow with `rem`. Text that Android enlarges
 * alone (`zoom`) asks for half as much more, since what is around it stays as it is.
 */
export function layoutFor({ width, height }: Viewport, insets = 0, rem = 16, zoom = 1): LayoutMode {
  const flat = height < FLAT_HEIGHT;
  const scale = ((rem / 16) * (1 + zoom)) / 2;
  return {
    split: width >= SPLIT_WIDTH * scale && !flat,
    side: width >= DESKTOP_REM * rem || (flat && width >= SIDE_WIDTH),
    short: height - insets < SHORT_HEIGHT * scale,
  };
}

/**
 * The page's size with the keyboard down. Android's keyboard makes the page shorter, which is not
 * folding: while a field has the focus, a page that only got shorter keeps its height, and one
 * that also changed width, folded or turned with the keyboard up, gets the keyboard's back.
 */
export function sizeWithoutKeyboard(
  last: { page: Viewport; full: Viewport },
  page: Viewport,
  typing: boolean,
): Viewport {
  if (!typing) return page;
  if (page.width === last.full.width)
    return { width: page.width, height: Math.max(page.height, last.full.height) };
  return { width: page.width, height: page.height + (last.full.height - last.page.height) };
}

/** The root's client size: on a phone `innerWidth` can include what overflowed before a fold. */
export function pageSize(): Viewport {
  return {
    width: document.documentElement.clientWidth || window.innerWidth,
    height: document.documentElement.clientHeight || window.innerHeight,
  };
}

function typing() {
  const active = document.activeElement;
  return (
    active instanceof HTMLElement &&
    (active.isContentEditable || active.matches('input, textarea, select'))
  );
}

/** A length styles.css registers with `@property`, or the browser reports, in CSS pixels. */
const lengthOf = (name: string) =>
  Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)) || 0;

/** Where the page column starts: beside a dock at the left edge, or at the safe area's. */
export const dockInlineSpace = () => lengthOf('--dock-inline-space');

/** Folding sends a few sizes on the way, some of no pose at all. Only the one it rests at counts. */
const SETTLE_MS = 120;

/** A keyboard is higher than what else shortens a page while someone types, such as a browser's bar. */
const KEYBOARD_MIN = 120;
/** Whether the keyboard has made the page shorter. One that covers it instead is in `lib/keyboard.ts`. */
export const keyboardShortens = createStore(false);

const read = (size: Viewport) =>
  layoutFor(size, lengthOf('--safe-top') + lengthOf('--safe-bottom'), remInPixels(1), textZoom());
let last = { page: pageSize(), full: pageSize() };
export const layoutMode = createStore<LayoutMode>(read(last.full));

const measure = (width: number) => ({ width, rem: remInPixels(1), zoom: textZoom() });

/**
 * What sizes in script are worked out from: the page's width and one `rem` in CSS pixels, and how
 * much Android enlarges text (`textZoom`). It changes with the layout, not before.
 */
export const pageMeasure = createStore(measure(last.full.width));

/** What to do before the layout changes, such as noting what has the focus. */
const beforeChange = new Set<() => void>();
export function onBeforeLayoutChange(callback: () => void) {
  beforeChange.add(callback);
  return () => void beforeChange.delete(callback);
}

function publish({ side, short }: LayoutMode) {
  const { dataset } = document.documentElement;
  if (side) dataset.dockSide = '';
  else delete dataset.dockSide;
  if (short) dataset.short = '';
  else delete dataset.short;
}

const publishZoom = () =>
  document.documentElement.style.setProperty('--text-zoom', String(pageMeasure.get().zoom));

function fontChanged() {
  const { rem, zoom } = pageMeasure.get();
  return remInPixels(1) !== rem || textZoom() !== zoom;
}

let settling = false;
/** Whether the page's size is still changing, or the layout has yet to follow it. */
export const layoutSettling = () => settling;

/** Reads the page's size and takes the layout it asks for. */
export function updateLayout() {
  settling = false;
  const page = pageSize();
  last = { page, full: sizeWithoutKeyboard(last, page, typing()) };
  keyboardShortens.set(last.full.height - page.height >= KEYBOARD_MIN);
  const next = read(last.full);
  const now = layoutMode.get();
  if (next.split !== now.split || next.side !== now.side || next.short !== now.short) {
    for (const callback of beforeChange) callback();
    // The attributes first: what renders for the new layout is measured with its styles.
    publish(next);
    layoutMode.set(next);
  }
  if (page.width !== pageMeasure.get().width || fontChanged()) {
    pageMeasure.set(measure(page.width));
    publishZoom();
  }
}

/** The layout in use. In CSS it is the `short:` and `side:` variants (styles.css). */
export const useLayoutMode = () => layoutMode.use();

/** Follows the page's size, and the browser's or the phone's font size. Called once, by the shell. */
export function useLayoutWatcher() {
  useEffect(() => {
    updateLayout();
    let timer = 0;
    const settle = () => {
      settling = true;
      window.clearTimeout(timer);
      timer = window.setTimeout(updateLayout, SETTLE_MS);
    };
    window.addEventListener('resize', settle);
    // Another font size resizes no window, but it does this.
    const ruler = document.createElement('div');
    ruler.style.cssText = 'position:absolute;visibility:hidden;width:1rem;height:1lh';
    document.body.append(ruler);
    const observer =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => {
            if (fontChanged()) settle();
          });
    observer?.observe(ruler);
    return () => {
      observer?.disconnect();
      ruler.remove();
      settling = false;
      window.clearTimeout(timer);
      window.removeEventListener('resize', settle);
    };
  }, []);
}

publish(layoutMode.get());
publishZoom();
