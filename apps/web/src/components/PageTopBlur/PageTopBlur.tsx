import { motion } from 'motion/react';
import { useLayoutEffect } from 'react';
import { createStore } from '@/lib/store';

/** Whether the page on screen has scrolled its title into the corner, which brings the blur in. */
export const pageTopBlur = createStore(false);
/** The page that set it last: one that leaves after the next has come keeps its hands off. */
let owner: object | null = null;

/**
 * Hands the page's state to the top blur while `owns` says its header is the one on screen: a page
 * the pager is bringing in or taking away leaves it to the active one.
 */
export function usePageTopBlur(owns: boolean, collapsed: boolean) {
  useLayoutEffect(() => {
    if (!owns) return;
    const page = {};
    owner = page;
    pageTopBlur.set(collapsed);
    return () => {
      if (owner === page) pageTopBlur.set(false);
    };
  }, [owns, collapsed]);
}

/**
 * The glass that pages scroll under at the top of the screen, from Catch and Bounce, across the whole viewport:
 * behind a desktop's side dock and the open detail's pane, so no seam shows where the
 * page column ends. It is one for the shell, not one per page, so it stands still while the pager
 * slides pages under it rather than carrying an edge across the screen. Before the page column in
 * the document, at the header's z-index, so the header's controls and the pane sit
 * over it, and the page under it.
 */
export function PageTopBlur() {
  const shown = pageTopBlur.use();
  return (
    <motion.div
      aria-hidden
      data-page-top-blur=""
      className="page-top-blur pointer-events-none fixed inset-x-0 top-0 z-30 h-[calc(var(--safe-top)+8rem)]"
      initial={false}
      animate={{ opacity: shown ? 1 : 0 }}
      transition={{ duration: 0.2 }}
    />
  );
}
