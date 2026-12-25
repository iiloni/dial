import { brewHistory } from '@dial/shared/engine/history';
import { useEffect, useMemo, useState } from 'react';
import { historyBag } from './bagFacts';
import { useBrewers } from './brewers';
import { useBrews } from './brews';
import { useBurrZeroLog, useGrinders } from './grinders';
import { useAwaitingSync } from './syncStatus';
import { useCellar } from './useCellar';

/** How long what is there waits for kinds of rows that a bar may have none of. */
const GRACE_MS = 500;

/**
 * Whether to go on waiting for what may never come. The device's copies are read one after another,
 * so what it has follows soon; that it has none is only known once the server has answered.
 */
function useGrace(isWaiting: boolean) {
  const [isOver, setIsOver] = useState(false);
  useEffect(() => {
    if (!isWaiting) return;
    const timeout = setTimeout(() => setIsOver(true), GRACE_MS);
    return () => clearTimeout(timeout);
  }, [isWaiting]);
  return isWaiting && !isOver;
}

/**
 * Everything the next brew is worked out from: the cellar, the gear and every brew, joined once.
 * The Bar and the brew logger read it here.
 */
export function useBrewHistory() {
  const { bags, zone, isLoading: cellarLoading } = useCellar();
  const { brews, isLoading: brewsLoading } = useBrews();
  const { brewers, isLoading: brewersLoading } = useBrewers();
  const { grinders, isLoading: grindersLoading } = useGrinders();
  const { events, isLoading: eventsLoading } = useBurrZeroLog();
  const history = useMemo(
    () => brewHistory({ brews, bags: bags.map(historyBag), grinders, events, zone }),
    [brews, bags, grinders, events, zone],
  );
  // Each kind can come after the others, and without one of them the page would say what is not so:
  // that the bar is empty, that there is no history, or a grind from before the zero was adjusted.
  const bagsAwaited = useAwaitingSync(cellarLoading, bags.length);
  const brewersAwaited = useAwaitingSync(brewersLoading, brewers.length);
  const grindersAwaited = useAwaitingSync(grindersLoading, grinders.length);
  const eventsAwaited = useAwaitingSync(eventsLoading, events.length);
  const brewsAwaited = useAwaitingSync(brewsLoading, brews.length);
  const isNeeded = bagsAwaited || brewersAwaited;
  const isRestAwaited = useGrace(!isNeeded && (grindersAwaited || eventsAwaited || brewsAwaited));
  return {
    bags,
    zone,
    brewers,
    history,
    /** Whether to hold off showing anything, or saying that there is nothing. */
    isAwaited: isNeeded || isRestAwaited,
  };
}
