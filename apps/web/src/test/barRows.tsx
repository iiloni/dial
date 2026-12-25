import type { Mode } from '@dial/shared';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { act, render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { addBag, freezeBag } from '@/lib/bags';
import { addBrewer } from '@/lib/brewers';
import { logBrew } from '@/lib/brews';
import { addCoffee } from '@/lib/coffees';
import { write } from '@/lib/collections';
import { addGrinder } from '@/lib/grinders';
import { bags } from '@/lib/synced/bags';
import { brewers } from '@/lib/synced/brewers';
import { brewLogs } from '@/lib/synced/brewLogs';
import { caffeineEntries } from '@/lib/synced/caffeineEntries';
import { coffees } from '@/lib/synced/coffees';
import { freezeIntervals } from '@/lib/synced/freezeIntervals';
import { grinders } from '@/lib/synced/grinders';
import { userSettings } from '@/lib/synced/userSettings';
import { updateUserSettings } from '@/lib/userSettings';

/**
 * A bar in memory for tests of what the Bar shows. A test that uses it mocks the collections as
 * `memoryCollections.ts` says, and `@/lib/auth` with a signed-in user.
 */

/** Long ago, so that no test depends on the time of day. */
const OPENED = '2026-01-10';

/** A coffee and a bag of it, open unless the values say otherwise. Returns the bag's id. */
export const bagOf = (name: string, values: object = {}) =>
  addBag({
    coffeeId: addCoffee({ name, roaster: 'Harbor' }),
    initialWeightGrams: 250,
    currency: 'USD',
    openedDate: OPENED,
    ...values,
  });

/** One that is all in the freezer. */
export function frozenBagOf(name: string) {
  const id = bagOf(name);
  freezeBag(id);
  return id;
}

export function gear() {
  const grinderId = addGrinder({ name: 'Niche', scaleMin: 0, scaleMax: 10, scaleStep: 0.1 });
  const machine = addBrewer({ name: 'Machine', archetype: 'espresso' });
  const v60 = addBrewer({ name: 'V60', archetype: 'pour_over' });
  return { grinderId, machine, v60 };
}

export const pull = (bagId: string, brewerId: string, values: object = {}) =>
  logBrew({
    bagId,
    brewerId,
    brewedAt: '2026-01-20T08:00:00.000Z',
    drinkStyle: 'straight_espresso',
    doseGrams: 18,
    yieldGrams: 36,
    brewTimeSeconds: 29,
    ...values,
  });

export const setMode = (mode: Mode) => updateUserSettings({ mode });

/** An empty bar, in a browser that has what sheets and pages ask of one. */
export function emptyBar() {
  localStorage.clear();
  vi.stubGlobal('matchMedia', (media: string) => ({
    matches: false,
    media,
    addEventListener() {},
    removeEventListener() {},
  }));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  Element.prototype.scrollTo = () => {};
  write(() => {
    for (const collection of [
      caffeineEntries,
      brewLogs,
      freezeIntervals,
      bags,
      coffees,
      brewers,
      grinders,
      userSettings,
    ])
      for (const id of [...collection.keys()]) collection.delete(id);
  });
}

/** Shows it on a page of an app that has the pages the Bar leads to. */
export async function showAtBar(content: ReactNode) {
  const root = createRootRoute();
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path: '/',
        component: () => <TooltipProvider>{content}</TooltipProvider>,
      }),
      ...['/brew', '/cellar', '/insights'].map((path) =>
        createRoute({ getParentRoute: () => root, path, component: () => null }),
      ),
    ]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  await act(() => router.load());
  await act(async () => {
    render(<RouterProvider router={router} />);
  });
  const address = () => ({
    path: router.state.location.pathname,
    search: router.state.location.search as object,
  });
  return { address };
}
