import { brewHistory } from '@dial/shared/engine/history';
import { useMemo } from 'react';
import { historyBag } from './bagFacts';
import { useBrewers } from './brewers';
import { useBrews } from './brews';
import { useBurrZeroLog, useGrinders } from './grinders';
import { useAwaitingSync } from './syncStatus';
import { useCellar } from './useCellar';

/**
 * Everything the next brew is worked out from: the cellar, the gear and every brew, joined once.
 * The Bar and the brew logger read it here.
 */
export function useBrewHistory() {
  const { bags, zone, isAwaited: cellarAwaited } = useCellar();
  const { brews, isLoading: brewsLoading } = useBrews();
  const { brewers, isLoading: brewersLoading } = useBrewers();
  const { grinders, isLoading: grindersLoading } = useGrinders();
  const { events, isLoading: eventsLoading } = useBurrZeroLog();
  const history = useMemo(
    () => brewHistory({ brews, bags: bags.map(historyBag), grinders, events, zone }),
    [brews, bags, grinders, events, zone],
  );
  const gearLoading = brewersLoading || grindersLoading || eventsLoading;
  // Each kind can come after the others, and half of them would say that there is no history.
  const gearAwaited = useAwaitingSync(gearLoading, Math.min(brewers.length, grinders.length));
  const brewsAwaited = useAwaitingSync(brewsLoading, brews.length);
  return {
    bags,
    zone,
    brewers,
    history,
    /** Whether to hold off showing anything, or saying that there is nothing. */
    isAwaited: cellarAwaited || gearAwaited || brewsAwaited,
  };
}
