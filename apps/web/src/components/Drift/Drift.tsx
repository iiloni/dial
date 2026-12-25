import { CalendarPlus, ChartSpline, ChevronsUpDown, Snowflake } from 'lucide-react';
import { useMemo, useState } from 'react';
import { BottomSheet } from '@/components/BottomSheet/BottomSheet';
import { DriftChart } from '@/components/DriftChart/DriftChart';
import { EmptyState } from '@/components/EmptyState/EmptyState';
import { SearchList } from '@/components/SearchList/SearchList';
import { SectionCard } from '@/components/SectionCard/SectionCard';
import { Button } from '@/components/ui/button';
import { openCellarSheet } from '@/lib/cellarSheets';

import { choose, chooseCoffee, driftChoice } from '@/lib/driftChoice';
import { bagTexts, leftOutText, shownText, trendTexts } from '@/lib/driftText';
import type { DriftSubject } from '@/lib/driftView';
import { ARCHETYPE_NAMES } from '@/lib/gearText';
import { haptics } from '@/lib/haptics';
import { useToday } from '@/lib/useCellar';
import { useDrift } from '@/lib/useDrift';
import { cn } from '@/lib/utils';
import { DriftBags, DriftFilters, hasFilters } from './DriftFilters';
import { DriftLegend } from './DriftLegend';

/** How the grind for a coffee moves as its beans age (docs/spec.md, "Drift"). */
export function Drift() {
  const choice = driftChoice.use();
  const { subject, marks, view, zone, isAwaited } = useDrift(choice);
  const today = useToday();
  const names = useMemo(
    () =>
      bagTexts(
        (marks?.marks ?? []).map(({ bag }) => bag),
        today,
      ),
    [marks, today],
  );
  if (isAwaited) return null;
  if (!subject || !marks || !view)
    return <EmptyState icon={ChartSpline} title="Log a few brews of one coffee to see its drift" />;

  const { coffee, grinder, archetype, brews, leftOut } = subject;
  const dates = { zone, today };
  const left = leftOutText(leftOut);
  if (!grinder || !archetype || brews.length === 0)
    return (
      <div className="flex flex-col gap-4">
        <CoffeePicker subject={subject} />
        <NothingToShow subject={subject} />
        {left && <LeftOutLine text={left} className="text-center" />}
      </div>
    );

  const hasSide = hasFilters(subject, view) || view.bags.length > 1;
  const said = trendTexts(view.lines, grinder, marks.swaps, dates);
  const shown = shownText(
    view,
    { archetype: ARCHETYPE_NAMES[archetype], grinder: grinder.name },
    marks.swaps,
    dates,
  );
  return (
    // By the room the page has, which is less beside an open view.
    <div className="@container pb-2">
      <div
        className={cn(
          'grid items-start gap-4',
          hasSide &&
            '@min-[24rlh]:grid-cols-[minmax(0,1fr)_14rem] @min-[32rlh]:grid-cols-[minmax(0,1fr)_18rem]',
        )}
      >
        <div className="flex min-w-0 flex-col gap-3">
          <CoffeePicker subject={subject} />
          <SectionCard label="Grind drift">
            <div className="flex min-w-0 flex-col gap-3 short:gap-2">
              <div className="flex flex-col gap-0.5">
                {said.length === 1 && (
                  <p className="text-balance font-medium tabular-nums">{said[0]}</p>
                )}
                <p className="text-muted-foreground text-sm tabular-nums">{shown}</p>
              </div>
              {view.marks.length > 0 ? (
                <>
                  <DriftChart
                    view={view}
                    grinder={grinder}
                    swaps={marks.swaps}
                    bagNames={names}
                    label={[
                      `Grind of ${coffee.name} by days since roast, finer at the top`,
                      shown,
                      ...said,
                    ].join('. ')}
                    dates={dates}
                  />
                  <DriftLegend view={view} />
                  {/* Several would push the chart off a small page. */}
                  {said.length > 1 && (
                    <ul aria-label="What the trends show" className="flex flex-col gap-0.5 text-sm">
                      {said.map((sentence) => (
                        <li key={sentence} className="tabular-nums">
                          {sentence}
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              ) : view.bags.length > 0 ? (
                <EmptyState
                  icon={ChartSpline}
                  title="Every bag is turned off"
                  action={
                    <Button
                      variant="secondary"
                      className="rounded-xl px-5"
                      onClick={() => choose(subject, { hidden: [] })}
                    >
                      Show them
                    </Button>
                  }
                />
              ) : (
                <EmptyState
                  icon={Snowflake}
                  title="All of these were ground from frozen"
                  action={
                    <Button
                      variant="secondary"
                      className="rounded-xl px-5"
                      onClick={() => choose(subject, { frozen: true })}
                    >
                      Show them
                    </Button>
                  }
                />
              )}
              {left && <LeftOutLine text={left} />}
            </div>
          </SectionCard>
        </div>
        {hasSide && (
          <div className="flex min-w-0 flex-col gap-4">
            <DriftFilters subject={subject} view={view} marks={marks} dates={dates} />
            <DriftBags subject={subject} view={view} names={names} />
          </div>
        )}
      </div>
    </div>
  );
}

/** Which coffee the chart is of, and a sheet with the others. */
function CoffeePicker({ subject: { coffee, coffees } }: { subject: DriftSubject }) {
  const [picking, setPicking] = useState(false);
  const name = (
    <span className="flex min-w-0 flex-1 items-baseline gap-2">
      <span className="truncate font-display font-semibold text-lg">{coffee.name}</span>
      <span className="truncate text-muted-foreground text-sm">{coffee.roaster}</span>
    </span>
  );
  if (coffees.length < 2) return <h2 className="flex px-1">{name}</h2>;
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={`Coffee: ${coffee.name}`}
        onClick={() => {
          haptics.toggle();
          setPicking(true);
        }}
        className="flex min-h-11 min-w-0 items-center gap-2 rounded-2xl border bg-card px-4 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/60"
      >
        {name}
        <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </button>
      <BottomSheet open={picking} onOpenChange={setPicking} title="Which coffee?">
        <SearchList
          noun="coffees"
          options={coffees.map(({ id, name, roaster }) => ({
            value: id,
            label: name,
            detail: roaster ?? '',
          }))}
          value={coffee.id}
          onChange={(id) => {
            chooseCoffee(id);
            setPicking(false);
          }}
        />
      </BottomSheet>
    </>
  );
}

/** What a coffee without a single mark lacks. */
function NothingToShow({ subject: { undatedBagId } }: { subject: DriftSubject }) {
  if (undatedBagId === null)
    return (
      <EmptyState icon={ChartSpline} title="Log a few brews of one coffee to see its drift">
        Only brews with a grinder and a grind have a place in the chart.
      </EmptyState>
    );
  return (
    <EmptyState
      icon={CalendarPlus}
      title="Add a roast date to see drift"
      action={
        <Button
          className="rounded-xl px-5"
          onClick={() => openCellarSheet({ kind: 'editBag', id: undatedBagId })}
        >
          Edit the bag
        </Button>
      }
    />
  );
}

const LeftOutLine = ({ text, className }: { text: string; className?: string }) => (
  <p className={cn('text-muted-foreground text-sm tabular-nums', className)}>{text}</p>
);
