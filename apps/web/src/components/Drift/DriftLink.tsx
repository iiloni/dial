import { ChartSpline } from 'lucide-react';
import { useMemo } from 'react';
import { ListRow } from '@/components/ListRow/ListRow';
import { SectionCard } from '@/components/SectionCard/SectionCard';
import { plural } from '@/lib/cellarText';
import { useOpenDrift } from '@/lib/driftChoice';
import { trendTexts } from '@/lib/driftText';
import { NO_CHOICE } from '@/lib/driftView';
import { useToday } from '@/lib/useCellar';
import { useDrift } from '@/lib/useDrift';
import { useMode } from '@/lib/userSettings';

/** From a coffee to its drift chart, with what that shows. Guided has no chart to go to. */
export function DriftLink({ coffeeId }: { coffeeId: string }) {
  return useMode() === 'streamlined' ? <Row coffeeId={coffeeId} /> : null;
}

function Row({ coffeeId }: { coffeeId: string }) {
  const choice = useMemo(() => ({ ...NO_CHOICE, coffeeId }), [coffeeId]);
  const { subject, marks, view, zone, isAwaited } = useDrift(choice);
  const today = useToday();
  const openDrift = useOpenDrift();
  // Without a brew of its own, the chart would be of another coffee.
  if (isAwaited || subject?.coffee.id !== coffeeId || !subject.grinder || !marks || !view)
    return null;
  const [said] = trendTexts(view.lines, subject.grinder, marks.swaps, { zone, today });
  return (
    <SectionCard flush>
      <ListRow
        icon={ChartSpline}
        title="Grind drift"
        subtitle={said ?? plural(subject.brews.length, 'brew')}
        onPress={() => openDrift(coffeeId)}
      />
    </SectionCard>
  );
}
