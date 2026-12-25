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
  const { events } = useBurrZeroLog();
  const history = useMemo(
    () => brewHistory({ brews, bags: bags.map(historyBag), grinders, events, zone }),
    [brews, bags, grinders, events, zone],
  );
  // Each kind can come after the others, and without one of them the page would say what is not so:
  // that the bar is empty, or that there is no history. The Burr & Zero Log is not waited for: most
  // bars have none, and would all start later for it. A grind it changes is right a moment later.
  const bagsAwaited = useAwaitingSync(cellarLoading, bags.length);
  const brewersAwaited = useAwaitingSync(brewersLoading, brewers.length);
  const grindersAwaited = useAwaitingSync(grindersLoading, grinders.length);
  const brewsAwaited = useAwaitingSync(brewsLoading, brews.length);
  const isNeeded = bagsAwaited || brewersAwaited;
  const isRestAwaited = useGrace(!isNeeded && (grindersAwaited || brewsAwaited));
  // A device that comes back online awaits what it still lacks. Hiding for that what it already
  // shows would close what was opened there.
  const isAwaited = isNeeded || isRestAwaited;
  const [isShown, setIsShown] = useState(false);
  if (!isShown && !isAwaited && bags.length > 0) setIsShown(true);
  return {
    bags,
    zone,
    brewers,
    history,
    /** The Burr & Zero Log, which can come after the rest and correct a grind. */
    events,
    /** Whether to hold off showing anything, or saying that there is nothing. */
    isAwaited: isAwaited && !isShown,
  };
}
