import { useNavigate, useRouterState } from '@tanstack/react-router';
import { useCallback, useLayoutEffect } from 'react';
import { isRunning } from './brewClock';
import type { BrewSearch } from './brewSearch';
import { getBrewTimer, resetBrewTimer } from './brewTimer';
import { trimPath } from './dockState';
import { createStore } from './store';

export const BREW_PATH = '/brew';
export const isBrewPath = (pathname: string) => trimPath(pathname) === BREW_PATH;

/** What `/brew` offers to do with the brew: Save. */
export type BrewAction = { label: string; onPress: () => void; disabled?: boolean };

/** Set by the page while it is open. The phone's dock shows it where Brew was. */
export const brewAction = createStore<BrewAction | null>(null);

/** Hands the page's action to the dock for as long as it is on screen. */
export function useBrewAction(action: BrewAction | null) {
  useLayoutEffect(() => brewAction.set(action), [action]);
  useLayoutEffect(() => () => brewAction.set(null), []);
}

const FIELDS = ['bag', 'brewer', 'from', 'edit'] as const satisfies (keyof BrewSearch)[];
/** Whether two addresses of the logger are of the same brew. */
export const isSameBrew = (a: BrewSearch, b: BrewSearch) =>
  FIELDS.every((field) => a[field] === b[field]);

/**
 * Opens the logger for a bag and brewer. While a timer runs, it leads back to the brew that is being
 * made instead. A paused one of another brew is reset, since its time says nothing about this one.
 * Does nothing on the page itself.
 */
export function useOpenBrew() {
  const navigate = useNavigate();
  const brewing = useRouterState({ select: ({ location }) => isBrewPath(location.pathname) });
  return useCallback(
    (search: BrewSearch) => {
      if (brewing) return;
      const timer = getBrewTimer();
      const goesBack = timer !== null && isRunning(timer);
      if (timer && !goesBack && !isSameBrew(timer.brew, search)) resetBrewTimer();
      void navigate({ to: BREW_PATH, search: goesBack ? timer.brew : search });
    },
    [brewing, navigate],
  );
}
