import { useNavigate, useRouterState } from '@tanstack/react-router';
import { useCallback, useEffect } from 'react';
import { z } from 'zod';
import { type DetailSearch, validateDetail } from './detailView';
import { type TabPath, tabPathOf } from './dockState';
import { readPreference, writePreference } from './storage';

/**
 * The tabs inside the main pages, in the order they are shown. The first is what the page's own
 * address opens; the others are in its `view` search parameter (docs/spec.md, "Navigation").
 */
export const PAGE_VIEWS = {
  '/cellar': ['beans', 'gear'],
  '/insights': ['caffeine', 'history', 'drift'],
} as const;
export type ViewedPath = keyof typeof PAGE_VIEWS;
export type PageView<P extends ViewedPath> = (typeof PAGE_VIEWS)[P][number];

/** A main page's search: its tab, and the thing open beside or over it. */
export type MainSearch<P extends TabPath> = DetailSearch &
  (P extends ViewedPath ? { view?: PageView<P> } : unknown);

function viewIn<P extends ViewedPath>(path: P, view: unknown): PageView<P> | undefined {
  return PAGE_VIEWS[path].find((each) => each === view);
}

/** Keeps what a main page's address may hold, and drops the rest. */
export function validateMainSearch<P extends TabPath>(path: P) {
  return (search: Record<string, unknown>): MainSearch<P> => {
    const view = path === '/' ? undefined : viewIn(path as ViewedPath, search.view);
    // The first tab is the page's own address, so each tab has one address only.
    const named = path !== '/' && view !== PAGE_VIEWS[path as ViewedPath][0] ? view : undefined;
    return { ...(named && { view: named }), ...validateDetail(search) } as MainSearch<P>;
  };
}

const keyFor = (path: ViewedPath) => `dial-view:${path.slice(1)}`;

/** The tab this device last had open on a page. */
function lastView<P extends ViewedPath>(path: P): PageView<P> {
  const stored = readPreference(keyFor(path), z.string(), '');
  return viewIn(path, stored) ?? PAGE_VIEWS[path][0];
}

/** The search that brings a page back on the tab it was left on, for the dock and the pager. */
export function returnSearch<P extends TabPath>(path: P): MainSearch<P> {
  return validateMainSearch(path)(
    path === '/' ? {} : { view: lastView(path as ViewedPath) },
  ) as MainSearch<P>;
}

/**
 * The tab open on a page, and what opens another. While the pager only previews the page, the
 * address is still another page's: it shows the tab it will open on.
 */
export function usePageView<P extends ViewedPath>(path: P) {
  const navigate = useNavigate();
  const open = useRouterState({
    select: ({ location }) =>
      tabPathOf(location.pathname) === path
        ? (viewIn(path, (location.search as { view?: unknown }).view) ?? PAGE_VIEWS[path][0])
        : null,
  });
  useEffect(() => {
    if (open !== null && lastView(path) !== open) writePreference(keyFor(path), open);
  }, [open, path]);
  const setView = useCallback(
    (view: PageView<P>) => {
      void navigate({
        to: '.',
        // Tabs replace history, as the dock's do, and keep what is open beside the page.
        search: (previous) => ({
          ...previous,
          view: view === PAGE_VIEWS[path][0] ? undefined : view,
        }),
        state: (previous) => previous,
        replace: true,
        resetScroll: false,
        viewTransition: false,
      });
    },
    [navigate, path],
  );
  return [(open ?? lastView(path)) as PageView<P>, setView] as const;
}
