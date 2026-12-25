import { useNavigate, useRouterState } from '@tanstack/react-router';
import { useCallback, useLayoutEffect } from 'react';
import { isRunning } from './brewClock';
import { getUnfinishedBrew, offerUnsaved, takeUnsaved, useOpenLogger } from './brewDraft';
import { BREW_PATH, isBrewPath, isSameBrew } from './brewPath';
import type { BrewSearch } from './brewSearch';
import { getBrewTimer } from './brewTimer';
import { createStore } from './store';

export { BREW_PATH, isBrewPath, isSameBrew };

/** What `/brew` offers to do with the brew: Save. */
export type BrewAction = { label: string; onPress: () => void; disabled?: boolean };

/** Set by the page while it is open. The phone's dock shows it where Brew was. */
export const brewAction = createStore<BrewAction | null>(null);

/** Hands the page's action to the dock for as long as it is on screen. */
export function useBrewAction(action: BrewAction | null) {
  useLayoutEffect(() => brewAction.set(action), [action]);
  useLayoutEffect(() => () => brewAction.set(null), []);
}

/** A second touch of a wet finger lands where Save was, on what has just taken its place. */
export const BOUNCE_MS = 400;
let leftAt = Number.NEGATIVE_INFINITY;
/** Called as the logger closes by a button of its own. */
export const noteLoggerLeft = () => {
  leftAt = performance.now();
};
/**
 * Whether the touch being handled is such a one. By when the finger landed: a slow phone is still
 * drawing the next page then, and gets round to it late.
 */
export const hasJustLeft = () =>
  (window.event?.timeStamp ?? performance.now()) - leftAt < BOUNCE_MS;

/**
 * Opens the logger for a bag and brewer. While a timer runs, it leads back to the brew that is being
 * made instead. A brew that was left unsaved makes room for another one, with Undo, and its timer
 * with it. An edit leaves both alone. Does nothing on the page itself.
 */
export function useOpenBrew() {
  const navigate = useNavigate();
  const openLogger = useOpenLogger();
  const brewing = useRouterState({ select: ({ location }) => isBrewPath(location.pathname) });
  return useCallback(
    (search: BrewSearch) => {
      if (brewing || hasJustLeft()) return;
      let to = search;
      if (!search.edit) {
        const timer = getBrewTimer();
        const unsaved = getUnfinishedBrew() ?? timer?.brew;
        if (unsaved && isRunning(timer)) to = unsaved;
        else if (!unsaved || !isSameBrew(unsaved, search))
          // With nothing in it, it goes without a word.
          offerUnsaved(takeUnsaved('new'), 'Put away the unsaved brew', openLogger);
      }
      void navigate({ to: BREW_PATH, search: to });
    },
    [brewing, navigate, openLogger],
  );
}
