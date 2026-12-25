import { costPerCup } from '@dial/shared/engine/cost';
import { useMemo } from 'react';
import { useBags } from './bags';
import { useAllBrews } from './brews';
import { groupBy } from './groupBy';
import { moneyText } from './money';

/** What a cup of each bag has cost so far, in words by the bag's id. Without a price or brews, none. */
export function useCupCosts(): ReadonlyMap<string, string> {
  const { brews } = useAllBrews();
  const { bags } = useBags();
  return useMemo(() => {
    const brewsOf = groupBy(brews, ({ bagId }) => bagId);
    const costs = new Map<string, string>();
    for (const bag of bags) {
      const cents = costPerCup(bag, brewsOf.get(bag.id) ?? []);
      if (cents !== null) costs.set(bag.id, moneyText(cents, bag.currency));
    }
    return costs;
  }, [brews, bags]);
}
