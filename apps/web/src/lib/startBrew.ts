import { useCallback } from 'react';
import { brewToStart } from './barOrder';
import { getUnfinishedBrew } from './brewDraft';
import { useOpenBrew } from './brewPage';
import { getBrewTimer } from './brewTimer';
import { bags } from './synced/bags';
import { brewers } from './synced/brewers';
import { brewLogs } from './synced/brewLogs';

/** The brew whose timer is paused, if it can still be made. One with a draft always comes back. */
function pausedBrew() {
  const { bag, brewer } = getBrewTimer()?.brew ?? {};
  const status = bags.get(bag ?? '')?.status;
  const isInUse = status !== undefined && status !== 'finished';
  return isInUse && brewers.get(brewer ?? '')?.archivedAt === null ? getBrewTimer()?.brew : null;
}

/**
 * The dock's Brew, and `B`: the brew that is most likely next, or the one that is not finished. It
 * reads the rows as it is pressed, so the dock does not follow them.
 */
export function useStartBrew() {
  const openBrew = useOpenBrew();
  return useCallback(() => {
    const brews = [...brewLogs.values()]
      .filter(({ deletedAt }) => deletedAt === null)
      .sort((a, b) => (a.brewedAt + a.id < b.brewedAt + b.id ? 1 : -1));
    openBrew(
      getUnfinishedBrew() ??
        pausedBrew() ??
        brewToStart([...bags.values()], [...brewers.values()], brews),
    );
  }, [openBrew]);
}
