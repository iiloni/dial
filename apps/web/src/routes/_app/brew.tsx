import type { Archetype } from '@dial/shared';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useState } from 'react';
import { BrewFrame } from '@/components/BrewFrame/BrewFrame';
import { BrewTimer } from '@/components/BrewTimer/BrewTimer';
import { SegmentedChoice } from '@/components/SegmentedChoice/SegmentedChoice';
import { Button } from '@/components/ui/button';
import { brewSearchSchema } from '@/lib/brewSearch';
import { moveBrewTimer, useBrewTimer } from '@/lib/brewTimer';

export const Route = createFileRoute('/_app/brew')({
  validateSearch: brewSearchSchema,
  component: BrewPage,
});

const KINDS: { value: Archetype; label: string }[] = [
  { value: 'espresso', label: 'Espresso' },
  { value: 'pour_over', label: 'Pour-over' },
  { value: 'immersion', label: 'Immersion' },
];

/**
 * The brew logger (docs/spec.md, "Brew logger"). Without a bag and a brewer there is nothing to
 * log, but the timer works. What it times is picked by hand until a brewer says so.
 */
function BrewPage() {
  const brew = Route.useSearch();
  const timed = useBrewTimer()?.archetype;
  const [archetype, setArchetype] = useState<Archetype>(timed ?? 'espresso');
  // What the timer is for stays picked after it is reset.
  if (timed && timed !== archetype) setArchetype(timed);
  return (
    <BrewFrame timer={<BrewTimer archetype={archetype} brew={brew} />}>
      <SegmentedChoice
        legend="What to time"
        options={KINDS}
        value={archetype}
        onChange={(kind) => {
          setArchetype(kind);
          moveBrewTimer({ archetype: kind });
        }}
      />
      <div className="flex flex-col items-center gap-3 text-center text-muted-foreground">
        <p>There is nothing to log yet: a brew needs a bag and a brewer.</p>
        <Button asChild variant="secondary">
          <Link to="/cellar">Open the Cellar</Link>
        </Button>
      </div>
    </BrewFrame>
  );
}
