import { useMemo } from 'react';
import { useBags, useFreezeIntervals } from './bags';
import { useBrews } from './brews';
import { useCoffees } from './coffees';
import { type DriftChoice, driftMarks, driftSubject, driftView } from './driftView';
import { useBurrZeroEvents, useGrinders } from './grinders';
import { useAwaitingSync } from './syncStatus';
import { useBarZone } from './useCellar';

/** The drift chart's rows, and what it makes of them for a choice (`driftView.ts`). */
export function useDrift(choice: DriftChoice) {
  const { brews, isLoading: brewsLoading } = useBrews();
  const { bags, isLoading: bagsLoading } = useBags();
  const { coffees, isLoading: coffeesLoading } = useCoffees();
  const { grinders, isLoading: grindersLoading } = useGrinders();
  const { freezeIntervals, isLoading: portionsLoading } = useFreezeIntervals();
  const zone = useBarZone();
  const { coffeeId, grinderId, archetype } = choice;
  const subject = useMemo(
    () => driftSubject({ brews, bags, coffees, grinders }, { coffeeId, grinderId, archetype }),
    [brews, bags, coffees, grinders, coffeeId, grinderId, archetype],
  );
  const { events, isLoading: eventsLoading } = useBurrZeroEvents(subject?.grinder?.id ?? '');
  const marks = useMemo(
    () => (subject ? driftMarks(subject, events, freezeIntervals, zone) : null),
    [subject, events, freezeIntervals, zone],
  );
  const view = useMemo(() => (marks ? driftView(marks, choice) : null), [marks, choice]);
  const isLoading =
    brewsLoading || bagsLoading || coffeesLoading || grindersLoading || portionsLoading;
  return {
    subject,
    marks,
    view,
    zone,
    /** Whether to hold off saying that there is nothing. */
    isAwaited: useAwaitingSync(isLoading || eventsLoading, subject ? 1 : 0),
  };
}
