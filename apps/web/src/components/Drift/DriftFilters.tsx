import { useState } from 'react';
import { ChoicePills } from '@/components/ChoicePills/ChoicePills';
import { SectionCard } from '@/components/SectionCard/SectionCard';
import { SegmentedChoice } from '@/components/SegmentedChoice/SegmentedChoice';
import { SwitchField } from '@/components/SwitchField/SwitchField';
import { Switch } from '@/components/ui/switch';
import { plural } from '@/lib/cellarText';
import { choose, driftChoice } from '@/lib/driftChoice';
import { baselineText, type Dates } from '@/lib/driftText';
import type { DriftMarks, DriftSubject, DriftView } from '@/lib/driftView';
import { ARCHETYPE_NAMES } from '@/lib/gearText';
import { haptics } from '@/lib/haptics';
import { cn } from '@/lib/utils';

export const hasFilters = (
  { grinders, archetypes }: DriftSubject,
  { baselines, hasBothFeedings, frozenCount }: DriftView,
) =>
  [grinders, archetypes, baselines].some(({ length }) => length > 1) ||
  hasBothFeedings ||
  frozenCount > 0;

/** The filters that leave something to choose. */
export function DriftFilters({
  subject,
  view,
  marks: { swaps },
  dates,
}: {
  subject: DriftSubject;
  view: DriftView;
  marks: DriftMarks;
  dates: Dates;
}) {
  const { grinders, grinder, archetypes, archetype } = subject;
  const { baselines, baseline, hasBothFeedings, feeding, frozenCount } = view;
  const { frozen } = driftChoice.use();
  if (!hasFilters(subject, view)) return null;
  return (
    <SectionCard title="Show">
      <div className="flex flex-col gap-4">
        {grinders.length > 1 && (
          <ChoicePills
            legend="Grinder"
            options={grinders.map(({ id, name }) => ({ value: id, label: name }))}
            chosen={grinder ? [grinder.id] : []}
            onToggle={(grinderId) => {
              if (grinderId === grinder?.id) return;
              // Its burrs, and how it is fed, are its own.
              choose(subject, { grinderId, baseline: null, feeding: null });
            }}
          />
        )}
        {archetypes.length > 1 && (
          <ChoicePills
            legend="Brewed as"
            options={archetypes.map((value) => ({ value, label: ARCHETYPE_NAMES[value] }))}
            chosen={archetype ? [archetype] : []}
            onToggle={(next) => {
              if (next !== archetype) choose(subject, { archetype: next, feeding: null });
            }}
          />
        )}
        {baselines.length > 1 && (
          <ChoicePills
            legend="Burrs"
            options={[
              ...baselines.map((each) => ({
                value: swaps[each]?.id ?? 'current',
                label: baselineText(each, swaps, dates),
              })),
              { value: 'all', label: 'All' },
            ]}
            chosen={[baseline === 'all' ? baseline : (swaps[baseline]?.id ?? 'current')]}
            onToggle={(value) => choose(subject, { baseline: value })}
          />
        )}
        {hasBothFeedings && (
          <div>
            <p aria-hidden className="mb-2 font-medium text-sm">
              Feeding
            </p>
            <SegmentedChoice
              legend="Feeding"
              options={[
                { value: 'normal', label: 'Normal' },
                { value: 'slow', label: 'Slow-fed' },
                { value: 'both', label: 'Both' },
              ]}
              value={feeding}
              onChange={(next) => choose(subject, { feeding: next })}
            />
          </div>
        )}
        {frozenCount > 0 && (
          <SwitchField
            label="Ground from frozen"
            hint={`${plural(frozenCount, 'brew')}, not in the trend`}
            checked={frozen}
            onChange={(next) => choose(subject, { frozen: next })}
          />
        )}
      </div>
    </SectionCard>
  );
}

/** More bags than this fold, so the list never pushes everything else away. */
const FEW_BAGS = 6;

/** The bags on the chart: each can be turned off, and a tap on its name picks it out. */
export function DriftBags({
  subject,
  view: { bags, bagId },
  names,
}: {
  subject: DriftSubject;
  view: DriftView;
  names: ReadonlyMap<string, string>;
}) {
  const { hidden } = driftChoice.use();
  const [showsAll, setShowsAll] = useState(false);
  if (bags.length < 2) return null;
  const listed = showsAll || bags.length <= FEW_BAGS + 1 ? bags : bags.slice(0, FEW_BAGS);
  return (
    <SectionCard title="Bags" flush>
      {listed.map(({ bag, brews, isHidden }) => {
        const name = names.get(bag.id) ?? '';
        const isPicked = bag.id === bagId;
        return (
          <div
            key={bag.id}
            className={cn('flex items-center gap-2 pr-3', isPicked && 'bg-foreground/[0.06]')}
          >
            <button
              type="button"
              aria-pressed={isPicked}
              aria-label={`Pick out ${name}`}
              disabled={isHidden}
              onClick={() => {
                haptics.selection();
                choose(subject, { bagId: isPicked ? null : bag.id });
              }}
              className="flex min-h-13 min-w-0 flex-1 flex-col justify-center py-2 pl-4 text-left outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/60 focus-visible:ring-inset"
            >
              <span className={cn('text-sm', isHidden ? 'text-muted-foreground' : 'font-medium')}>
                {name}
              </span>
              <span className="text-foreground/70 text-xs tabular-nums">
                {[plural(brews, 'brew'), isPicked && 'picked out'].filter(Boolean).join(' · ')}
              </span>
            </button>
            <Switch
              aria-label={`Show ${name}`}
              checked={!isHidden}
              onCheckedChange={(on) => {
                haptics.toggle();
                choose(subject, {
                  hidden: on ? hidden.filter((id) => id !== bag.id) : [...hidden, bag.id],
                });
              }}
            />
          </div>
        );
      })}
      {listed.length < bags.length && (
        <button
          type="button"
          onClick={() => setShowsAll(true)}
          className="min-h-12 w-full px-4 text-left font-medium text-brand text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/60 focus-visible:ring-inset"
        >
          {plural(bags.length - listed.length, 'more bag', 'more bags')}
        </button>
      )}
    </SectionCard>
  );
}
