import { ChevronDown, CupSoda, type LucideIcon, Plus, Settings2 } from 'lucide-react';
import { type ReactNode, useMemo, useState } from 'react';
import { Badge } from '@/components/Badge/Badge';
import { Collapse } from '@/components/Collapse/Collapse';
import { EmptyState } from '@/components/EmptyState/EmptyState';
import { ListRow } from '@/components/ListRow/ListRow';
import { PressButton } from '@/components/PressButton/PressButton';
import { SectionCard } from '@/components/SectionCard/SectionCard';
import { SlidingList } from '@/components/SlidingList/SlidingList';
import { Button } from '@/components/ui/button';
import { useBrewers } from '@/lib/brewers';
import { openCellarSheet } from '@/lib/cellarSheets';
import { plural } from '@/lib/cellarText';
import { openDetail, openedDetail } from '@/lib/detailView';
import type { GearKind } from '@/lib/gearActions';
import { ARCHETYPE_NAMES, recipeText, scaleText } from '@/lib/gearText';
import { type Listed, listedBrewers, listedGrinders } from '@/lib/gearView';
import { useGrinders } from '@/lib/grinders';
import { haptics } from '@/lib/haptics';
import { useAwaitingSync } from '@/lib/syncStatus';
import { useTemperature } from '@/lib/userSettings';
import { cn } from '@/lib/utils';

/** The Cellar's grinders and brewers (docs/spec.md, "Gear"), side by side where there is room. */
export function Gear() {
  const { grinders, isLoading: grindersLoading } = useGrinders();
  const { brewers, isLoading: brewersLoading } = useBrewers();
  const temperature = useTemperature();
  // Each for itself: the two stream apart.
  const awaited = {
    grinders: useAwaitingSync(grindersLoading, grinders.length),
    brewers: useAwaitingSync(brewersLoading, brewers.length),
  };
  const lists = useMemo(
    () => ({ grinders: listedGrinders(grinders), brewers: listedBrewers(brewers) }),
    [grinders, brewers],
  );
  return (
    <div className="@container pb-2">
      <div className="grid items-start gap-x-4 gap-y-6 @min-[28rlh]:grid-cols-2">
        <GearList
          kind="grinder"
          title="Grinders"
          icon={Settings2}
          {...lists.grinders}
          isAwaited={awaited.grinders}
          line={scaleText}
          onNew={() => openCellarSheet({ kind: 'newGrinder' })}
        />
        <GearList
          kind="brewer"
          title="Brewers"
          icon={CupSoda}
          {...lists.brewers}
          isAwaited={awaited.brewers}
          line={(brewer) =>
            [ARCHETYPE_NAMES[brewer.archetype], recipeText(brewer, temperature.format)]
              .filter(Boolean)
              .join(' · ')
          }
          onNew={() => openCellarSheet({ kind: 'newBrewer' })}
        />
      </div>
    </div>
  );
}

function GearList<T extends { id: string; name: string }>({
  kind,
  title,
  icon,
  inUse,
  archived,
  isAwaited,
  line,
  onNew,
}: {
  kind: GearKind;
  title: string;
  icon: LucideIcon;
  inUse: readonly Listed<T>[];
  archived: readonly T[];
  /** Whether to hold off saying that there are none. */
  isAwaited: boolean;
  line: (row: T) => string;
  onNew: () => void;
}) {
  const [unfolded, setUnfolded] = useState(false);
  const opened = openedDetail.use()?.id;
  const label = `New ${kind}`;
  const rows = useMemo(() => [inUse, archived], [inUse, archived]);
  const row = (each: T, trailing?: ReactNode) => (
    <div key={each.id} data-slide={each.id}>
      <ListRow
        title={each.name}
        subtitle={line(each)}
        trailing={trailing}
        current={opened === each.id}
        onPress={() => openDetail({ kind, id: each.id })}
      />
    </div>
  );
  if (isAwaited) return null;
  if (inUse.length + archived.length === 0)
    return (
      <EmptyState
        icon={icon}
        title={`No ${kind}s yet`}
        action={
          <Button className="rounded-xl px-5" onClick={onNew}>
            <Plus aria-hidden />
            {label}
          </Button>
        }
      />
    );
  return (
    <SlidingList of={rows}>
      <div data-slide={title}>
        <SectionCard
          title={title}
          flush
          action={
            <Button variant="link" className="-my-2.5 h-11 px-1 has-[>svg]:px-1" onClick={onNew}>
              <Plus aria-hidden />
              {label}
            </Button>
          }
        >
          {inUse.map(({ row: each, isDefault }) => row(each, isDefault && <Badge>Default</Badge>))}
          {archived.length > 0 && (
            <div data-slide="archived">
              <PressButton
                aria-expanded={unfolded}
                onClick={() => {
                  haptics.selection();
                  setUnfolded(!unfolded);
                }}
                className="flex min-h-11 w-full items-center gap-2 px-4 text-muted-foreground text-sm tabular-nums focus-visible:ring-inset"
              >
                {plural(archived.length, 'archived', 'archived')}
                <ChevronDown
                  className={cn(
                    'size-4 transition-transform duration-200',
                    unfolded && 'rotate-180',
                  )}
                  aria-hidden
                />
              </PressButton>
              <Collapse open={unfolded}>
                <div className="divide-y border-t">{archived.map((each) => row(each))}</div>
              </Collapse>
            </div>
          )}
        </SectionCard>
      </div>
    </SlidingList>
  );
}
