import { idSchema } from '@dial/shared';
import type { AnyRouter } from '@tanstack/react-router';
import { tabPathOf } from './dockState';
import { createStore } from './store';

/**
 * The bag, coffee, grinder, brewer or brew that is open lives in the address of a main page, as
 * `?bag=<id>`, so Back closes it, a reload keeps it and a link opens it. `DetailHost` shows it, in
 * the pane beside the page or in a sheet over it. After Bounce's `trackerView.ts`.
 */
export const DETAIL_KINDS = ['bag', 'coffee', 'grinder', 'brewer', 'brew'] as const;
export type DetailKind = (typeof DETAIL_KINDS)[number];
export type Detail = { kind: DetailKind; id: string };
export type DetailSearch = { [Kind in DetailKind]?: string };

/** What a search opens: one thing at most, the first in the order above. */
export function detailIn(search: Record<string, unknown>): Detail | null {
  for (const kind of DETAIL_KINDS) {
    const parsed = idSchema.safeParse(search[kind]);
    if (parsed.success) return { kind, id: parsed.data };
  }
  return null;
}

/**
 * What an address opens. Only a main page's does: `/brew?bag=…` has a parameter of the same name for
 * what to brew.
 */
export const detailAt = ({ pathname, search }: { pathname: string; search: object }) =>
  tabPathOf(pathname) ? detailIn({ ...search }) : null;

export const detailSearch = (detail: Detail | null): DetailSearch =>
  detail ? { [detail.kind]: detail.id } : {};

export const validateDetail = (search: Record<string, unknown>) => detailSearch(detailIn(search));

export const detailKey = (detail: Detail) => `${detail.kind}:${detail.id}`;

const same = (a: Detail | null, b: Detail | null) =>
  a === b || (a !== null && b !== null && detailKey(a) === detailKey(b));

/** What is open, mirrored from the address for code outside the router (`DetailHost`). */
export const openedDetail = createStore<Detail | null>(null);

/** Follows the address, keeping the object while it names the same thing. */
export function followDetail(detail: Detail | null) {
  if (!same(openedDetail.get(), detail)) openedDetail.set(detail);
}

declare module '@tanstack/react-router' {
  interface HistoryState {
    /** Opening a view made this entry, so closing it goes back rather than leaving one behind. */
    detailPushed?: boolean;
  }
}

export type DetailNavigation = {
  /** Changes what the address opens, in a new entry or in place of this one. */
  show: (detail: Detail | null, options: { push: boolean }) => void;
  back: () => void;
  /** Whether opening a view made the entry on screen. */
  pushed: () => boolean;
};
let navigation: DetailNavigation | null = null;
let opener: HTMLElement | null = null;

/** Lets the shell open and close views through its router. Returns what stops it. */
export function connectDetailView(next: DetailNavigation) {
  navigation = next;
  return () => {
    if (navigation === next) navigation = null;
  };
}

/** What had the focus when the view opened, which takes it back when it closes. */
export const detailOpener = () => opener;

/**
 * Opens something over the page or beside it. One opened from another takes its place, so Back
 * still closes the view in one step.
 */
export function openDetail(detail: Detail) {
  const current = openedDetail.get();
  if (!navigation || same(current, detail)) return;
  if (current === null)
    opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  openedDetail.set(detail);
  navigation.show(detail, { push: current === null });
}

export function closeDetail() {
  if (!navigation || openedDetail.get() === null) return;
  // At once, so a second tap while history moves does not go back twice.
  openedDetail.set(null);
  if (navigation.pushed()) navigation.back();
  else navigation.show(null, { push: false });
}

/**
 * Opening, swapping or closing a view leaves the page where it was: going back is a navigation
 * that cannot be told to, and the router would scroll to the top. Bounce's.
 */
export function keepScrollAcrossDetails(router: AnyRouter) {
  let held: { left: number; top: number } | null = null;
  router.subscribe('onBeforeLoad', ({ fromLocation, toLocation, pathChanged }) => {
    const unchanged =
      !fromLocation || same(detailIn(fromLocation.search), detailIn(toLocation.search));
    held = pathChanged || unchanged ? null : { left: window.scrollX, top: window.scrollY };
  });
  router.subscribe('onRendered', () => {
    const position = held;
    held = null;
    // In a microtask, so it follows the router's own scrolling whichever listener runs first.
    if (position) queueMicrotask(() => window.scrollTo({ ...position, behavior: 'instant' }));
  });
}
