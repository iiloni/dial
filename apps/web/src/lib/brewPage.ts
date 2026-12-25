import { idSchema } from '@dial/shared';
import { useNavigate, useRouterState } from '@tanstack/react-router';
import { useCallback, useLayoutEffect } from 'react';
import { z } from 'zod';
import { trimPath } from './dockState';
import { createStore } from './store';

export const BREW_PATH = '/brew';
export const isBrewPath = (pathname: string) => trimPath(pathname) === BREW_PATH;

const id = idSchema.optional().catch(undefined);

/** `/brew`'s search: what to brew, or the brew to make again or to edit (docs/spec.md). */
export const brewSearchSchema = z.object({ bag: id, brewer: id, from: id, edit: id });

/** What `/brew` offers to do with the brew: Save. */
export type BrewAction = { label: string; onPress: () => void; disabled?: boolean };

/** Set by the page while it is open. The phone's dock shows it where Brew was. */
export const brewAction = createStore<BrewAction | null>(null);

/** Hands the page's action to the dock for as long as it is on screen. */
export function useBrewAction(action: BrewAction | null) {
  useLayoutEffect(() => brewAction.set(action), [action]);
  useLayoutEffect(() => () => brewAction.set(null), []);
}

/** The dock's Brew, and `B`. Does nothing on the page itself. */
export function useStartBrew() {
  const navigate = useNavigate();
  const brewing = useRouterState({ select: ({ location }) => isBrewPath(location.pathname) });
  return useCallback(() => {
    if (!brewing) void navigate({ to: BREW_PATH });
  }, [brewing, navigate]);
}
