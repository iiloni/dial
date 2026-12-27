import type { BrewLog } from '@dial/shared';
import { burrHistory } from '@dial/shared/engine/burrs';
import { localDate } from '@dial/shared/engine/days';
import { brewSession } from '@dial/shared/engine/session';
import { useMemo, useState } from 'react';
import { SectionCard } from '@/components/SectionCard/SectionCard';
import { TasteMark } from '@/components/TasteMark/TasteMark';
import { useAllBrews } from '@/lib/brews';
import { recipeText } from '@/lib/brewText';
import { timeText } from '@/lib/caffeineText';
import { useHour12 } from '@/lib/clock';
import { openDetail } from '@/lib/detailView';
import { useBurrZeroLog, useGrinders } from '@/lib/grinders';
import { haptics } from '@/lib/haptics';
import { dayText, unbroken } from '@/lib/historyText';
import { changesText, shotChanges } from '@/lib/sessionText';
import { useUserSettings } from '@/lib/userSettings';
import { cn } from '@/lib/utils';

/** The shots shown around the open one, and how many more each time. */
const BEFORE = 4;
const AFTER = 1;
const MORE = 20;

/**
 * The shots that led to a brew, oldest first, and those that came after: what each was, how it
 * tasted, and what changed from the one before it. Left out for a brew that stands alone.
 */
export function BrewSession({ brew, zone, today }: { brew: BrewLog; zone: string; today: string }) {
  const { brews } = useAllBrews();
  const { grinders } = useGrinders();
  const { events } = useBurrZeroLog();
  const { tempUnit } = useUserSettings();
  useHour12();
  const [before, setBefore] = useState(BEFORE);
  const [after, setAfter] = useState(AFTER);

  // With the deleted ones, which it leads back through.
  const shots = useMemo(() => brewSession(brew, brews), [brew, brews]);
  const compared = useMemo(() => {
    const logs = new Map<string, ReturnType<typeof burrHistory>>();
    const burrs = (id: string) => {
      const log = logs.get(id) ?? burrHistory(id, events);
      logs.set(id, log);
      return log;
    };
    return { grinders, burrs, tempUnit };
  }, [grinders, events, tempUnit]);
  if (shots.length < 2) return null;

  const at = shots.findIndex(({ id }) => id === brew.id);
  const from = Math.max(0, at - before);
  const to = Math.min(shots.length, at + after + 1);
  const later = shots.length - to;
  const isEspresso = brew.archetype === 'espresso';
  return (
    <SectionCard
      title="Session"
      flush
      action={
        <span className="text-muted-foreground text-sm tabular-nums">
          {`${isEspresso ? 'Shot' : 'Brew'} ${at + 1} of ${shots.length}`}
        </span>
      }
    >
      {from > 0 && <More onPress={() => setBefore(before + MORE)}>{`${from} earlier`}</More>}
      <ol className="divide-y" aria-label={isEspresso ? 'Shots' : 'Brews'}>
        {shots.slice(from, to).map((shot, index) => {
          const previous = shots[from + index - 1];
          const date = localDate(shot.brewedAt, zone);
          const isSameDay = previous && localDate(previous.brewedAt, zone) === date;
          return (
            <li key={shot.id}>
              <Shot
                shot={shot}
                isOpen={shot.id === brew.id}
                changes={previous ? changesText(shotChanges(previous, shot, compared)) : null}
                when={isSameDay ? timeText(shot.brewedAt, zone) : dayText(date, today)}
              />
            </li>
          );
        })}
      </ol>
      {later > 0 && <More onPress={() => setAfter(after + MORE)}>{`${later} later`}</More>}
    </SectionCard>
  );
}

function Shot({
  shot,
  isOpen,
  changes,
  when,
}: {
  shot: BrewLog;
  isOpen: boolean;
  /** From the shot before it. Null for the first. */
  changes: string | null;
  when: string;
}) {
  return (
    <button
      type="button"
      aria-current={isOpen || undefined}
      disabled={isOpen}
      onClick={() => {
        haptics.selection();
        openDetail({ kind: 'brew', id: shot.id });
      }}
      className={cn(
        'flex w-full min-w-0 items-start gap-3 px-4 py-2.5 text-left outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/60 focus-visible:ring-inset',
        isOpen ? 'bg-foreground/[0.05]' : 'hover:bg-foreground/[0.03]',
      )}
    >
      <TasteMark
        taste={shot.tasteBucket}
        frozen={shot.groundFrozen}
        className="mt-[calc((1lh-1rem)/2)]"
      />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="wrap-anywhere font-medium tabular-nums">
          {changes ?? (shot.archetype === 'espresso' ? 'The first shot' : 'The first brew')}
        </span>
        <span className="text-muted-foreground text-sm tabular-nums">
          {unbroken(recipeText(shot))}
        </span>
      </span>
      <span className="shrink-0 text-muted-foreground text-sm tabular-nums leading-6">{when}</span>
    </button>
  );
}

function More({ onPress, children }: { onPress: () => void; children: string }) {
  return (
    <button
      type="button"
      onClick={() => {
        haptics.selection();
        onPress();
      }}
      className="min-h-11 w-full px-4 text-left font-medium text-brand text-sm outline-none transition-colors hover:bg-foreground/[0.03] focus-visible:ring-[3px] focus-visible:ring-ring/60 focus-visible:ring-inset"
    >
      {children}
    </button>
  );
}
