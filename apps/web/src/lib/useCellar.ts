import { deviceTimeZone, FALLBACK_TIME_ZONE } from '@dial/shared';
import { localDate } from '@dial/shared/engine/days';
import { useMemo, useSyncExternalStore } from 'react';
import { type BagFacts, bagFacts } from './bagFacts';
import { useBags, useFreezeIntervals } from './bags';
import { useBar } from './bars';
import { useCoffees } from './coffees';
import { groupBy } from './groupBy';
import { useAwaitingSync } from './syncStatus';
import { everyMinute, useMinute } from './useMinute';

/** The zone the bar's dates are read in: the device's own until the bar has arrived. */
export function useBarZone() {
  const { bar } = useBar();
  return bar?.timeZone ?? deviceTimeZone() ?? FALLBACK_TIME_ZONE;
}

/** Today in the bar's zone, as `YYYY-MM-DD`. Renders again when the date changes, not each minute. */
export function useToday() {
  const zone = useBarZone();
  return useSyncExternalStore(everyMinute, () => localDate(Date.now(), zone));
}

/**
 * Every coffee, and every bag with what follows from its rows, as they are now: its age, its badge
 * and its beans in the freezer. The Cellar, the open views and the Bar all read their bags here.
 */
export function useCellar() {
  const { coffees, isLoading: coffeesLoading } = useCoffees();
  const { bags: rows, isLoading: bagsLoading } = useBags();
  const { freezeIntervals, isLoading: portionsLoading } = useFreezeIntervals();
  const zone = useBarZone();
  const minute = useMinute();
  // biome-ignore lint/correctness/useExhaustiveDependencies: Ages go on with the clock.
  const bags = useMemo(() => {
    const at = Date.now();
    const coffeeOf = new Map(coffees.map((coffee) => [coffee.id, coffee]));
    const portionsOf = groupBy(freezeIntervals, ({ bagId }) => bagId);
    return rows.flatMap((bag): BagFacts[] => {
      const coffee = coffeeOf.get(bag.coffeeId);
      // Its coffee is on its way: the two stream apart.
      return coffee ? [bagFacts(bag, coffee, portionsOf.get(bag.id) ?? [], { at, zone })] : [];
    });
  }, [coffees, rows, freezeIntervals, zone, minute]);
  const isLoading = coffeesLoading || bagsLoading || portionsLoading;
  return {
    coffees,
    bags,
    zone,
    isLoading,
    /** Whether to hold off saying that there is nothing. */
    isAwaited: useAwaitingSync(isLoading, coffees.length),
    /** The same for one row, which can come after the others. */
    isRowAwaited: useAwaitingSync(isLoading, 0),
  };
}
