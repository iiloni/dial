import type { Archetype } from '@dial/shared';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { BrewFrame } from '@/components/BrewFrame/BrewFrame';
import { BrewTimer } from '@/components/BrewTimer/BrewTimer';
import { SectionCard } from '@/components/SectionCard/SectionCard';
import { SegmentedChoice } from '@/components/SegmentedChoice/SegmentedChoice';
import { Button } from '@/components/ui/button';
import { isSameBrew } from '@/lib/brewPage';
import { brewSearchSchema } from '@/lib/brewSearch';
import { recipeText } from '@/lib/brewText';
import { moveBrewTimer, useBrewTimer } from '@/lib/brewTimer';
import { useNextBrew } from '@/lib/useNextBrew';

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
 * The brew logger (docs/spec.md, "Brew logger"). It has no fields yet: it shows what the brew starts
 * from, and times it. Without a bag and a brewer what it times is picked by hand.
 */
function BrewPage() {
  const search = Route.useSearch();
  const { facts, brewer, next, isAwaited } = useNextBrew(search);
  const timer = useBrewTimer();
  const timed = timer?.archetype;
  const [picked, setPicked] = useState<Archetype>(timed ?? 'espresso');
  // What the timer is for stays picked after it is reset.
  if (timed && timed !== picked) setPicked(timed);
  const archetype = brewer?.archetype ?? picked;
  // One that was started before the brewer was known is of this kind too.
  const isOwn = timer !== null && isSameBrew(timer.brew, search);
  useEffect(() => {
    if (brewer && isOwn && timed !== brewer.archetype)
      moveBrewTimer({ archetype: brewer.archetype });
  }, [brewer, isOwn, timed]);
  return (
    <BrewFrame timer={<BrewTimer archetype={archetype} brew={search} />}>
      {facts && brewer && next ? (
        <SectionCard title={`${facts.coffee.name} with ${brewer.name}`}>
          <p className="font-semibold text-lg tabular-nums">
            {recipeText({ ...next.values, archetype })}
          </p>
          <p className="text-muted-foreground text-sm">
            {next.values.groundFrozen ? 'Ground from frozen' : 'From the counter'}
            {next.prediction && ` · ${next.prediction.basisLabel}`}
          </p>
        </SectionCard>
      ) : isAwaited ? null : (
        <>
          {!brewer && (
            <SegmentedChoice
              legend="What to time"
              options={KINDS}
              value={archetype}
              onChange={(kind) => {
                setPicked(kind);
                moveBrewTimer({ archetype: kind });
              }}
            />
          )}
          <div className="flex flex-col items-center gap-3 text-center text-muted-foreground">
            <p>There is nothing to log yet: a brew needs a bag and a brewer.</p>
            <Button asChild variant="secondary">
              <Link to="/cellar">Open the Cellar</Link>
            </Button>
          </div>
        </>
      )}
    </BrewFrame>
  );
}
