import { useNavigate } from '@tanstack/react-router';
import { useCallback } from 'react';
import { type DriftChoice, type DriftSubject, NO_CHOICE } from './driftView';
import { haptics } from './haptics';
import { createStore } from './store';

/**
 * What is picked in the drift chart. It outlives the tab, so that a look at another one or a fold
 * loses nothing, but not a reload: the chart then opens on what was brewed last.
 */
export const driftChoice = createStore<DriftChoice>(NO_CHOICE);

/**
 * Changes a filter of what is on show, and stays with that: a brew of another coffee, logged
 * meanwhile or on another device, must not come under filters that were never meant for it.
 */
export function choose(
  { coffee, grinder, archetype }: DriftSubject,
  changes: Partial<DriftChoice>,
) {
  driftChoice.set({
    ...driftChoice.get(),
    coffeeId: coffee.id,
    grinderId: grinder?.id ?? null,
    archetype,
    ...changes,
  });
}

/** Another coffee has bags, grinders and burrs of its own, so all else starts over. */
export const chooseCoffee = (coffeeId: string) => driftChoice.set({ ...NO_CHOICE, coffeeId });

/** Opens the drift of a coffee from anywhere. Back returns to where it was opened. */
export function useOpenDrift() {
  const navigate = useNavigate();
  return useCallback(
    (coffeeId: string) => {
      haptics.selection();
      chooseCoffee(coffeeId);
      void navigate({ to: '/insights', search: { view: 'drift' } });
    },
    [navigate],
  );
}
