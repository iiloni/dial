import { useMemo } from 'react';
import { useBags, useFreezeIntervals } from './bags';
import { useBrews } from './brews';
import { useCoffees } from './coffees';
import { type DriftChoice, driftMarks, driftSubject, driftView } from './driftView';
import { useBurrHistories, useGrinders } from './grinders';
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
  const { events, isLoading: eventsLoading } = useBurrHistories();
  const marks = useMemo(
    () => (subject ? driftMarks(subject, events, freezeIntervals, zone) : null),
    [subject, events, freezeIntervals, zone],
  );
  const view = useMemo(() => (marks ? driftView(marks, choice) : null), [marks, choice]);
  const isLoading = brewsLoading || bagsLoading || coffeesLoading || grindersLoading;
  const isSubjectAwaited = useAwaitingSync(isLoading, subject ? 1 : 0);
  // Without these the grinds and the ages are wrong, and so is what the trend says.
  const isLogAwaited = useAwaitingSync(eventsLoading, events.length);
  const areStaysAwaited = useAwaitingSync(portionsLoading, freezeIntervals.length);
  return {
    subject,
    marks,
    view,
    zone,
    /** Whether to hold off showing it, or saying that there is nothing. */
    isAwaited: isSubjectAwaited || isLogAwaited || areStaysAwaited,
  };
}
