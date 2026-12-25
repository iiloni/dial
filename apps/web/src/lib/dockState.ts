import type { MotionValue } from 'motion/react';
import { createStore } from './store';

/** The three main pages, in dock order. The pager moves between them side by side. */
export const TAB_PATHS = ['/', '/cellar', '/insights'] as const;
export type TabPath = (typeof TAB_PATHS)[number];

/** An address without the slash some are typed or linked with at the end. */
export const trimPath = (path: string) => (path.length > 1 ? path.replace(/\/$/, '') : path);

/** The main page at an address, or null for any other page. */
export function tabPathOf(path: string): TabPath | null {
  const trimmed = trimPath(path);
  return TAB_PATHS.find((tab) => tab === trimmed) ?? null;
}

/** Present through a page drag and its spring, so the dock shares the same timeline. */
export const pageSwipePosition = createStore<MotionValue<number> | null>(null);

/** The main page last open, which a page opened from its address leads back to. */
export const lastMainPage = createStore<TabPath>('/');
