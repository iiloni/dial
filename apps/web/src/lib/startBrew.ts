import { useCallback } from 'react';
import { brewToStart } from './barOrder';
import { useOpenBrew } from './brewPage';
import { bags } from './synced/bags';
import { brewers } from './synced/brewers';
import { brewLogs } from './synced/brewLogs';

/**
 * The dock's Brew, and `B`: the brew that is most likely next. It reads the rows as it is pressed, so
 * the dock does not follow them.
 */
export function useStartBrew() {
  const openBrew = useOpenBrew();
  return useCallback(() => {
    const brews = [...brewLogs.values()]
      .filter(({ deletedAt }) => deletedAt === null)
      .sort((a, b) => (a.brewedAt + a.id < b.brewedAt + b.id ? 1 : -1));
    openBrew(brewToStart([...bags.values()], [...brewers.values()], brews));
  }, [openBrew]);
}
