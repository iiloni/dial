import { nextBrew } from '@dial/shared/engine/nextBrew';
import { useMemo } from 'react';
import { historyBag } from './bagFacts';
import type { BrewSearch } from './brewSearch';
import { useBrewHistory } from './useBrewHistory';

/**
 * What `/brew`'s address asks for, filled in: the bag, the brewer and `next`, what the brew starts
 * from. A brew to make again brings its own bag and brewer, unless the address names others. Each is
 * null while it is not known.
 */
export function useNextBrew({ bag, brewer, from }: BrewSearch) {
  const { bags, brewers, history, isAwaited } = useBrewHistory();
  return useMemo(() => {
    const again = from ? history.brew(from) : undefined;
    const bagId = bag ?? again?.bagId;
    const brewerId = brewer ?? again?.brewerId;
    // Beans that are gone are not brewed again: another bag has to be picked.
    const facts = bags.find((each) => each.bag.id === bagId && each.bag.status !== 'finished');
    const used = brewers.find(({ id, archivedAt }) => id === brewerId && archivedAt === null);
    const next =
      facts && used
        ? nextBrew({ bag: historyBag(facts), brewer: used, history, at: Date.now(), from })
        : null;
    return { facts: facts ?? null, brewer: used ?? null, next, isAwaited };
  }, [bag, brewer, from, bags, brewers, history, isAwaited]);
}
