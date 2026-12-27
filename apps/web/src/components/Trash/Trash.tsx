import type { BrewLog } from '@dial/shared';
import { localDate } from '@dial/shared/engine/days';
import { Coffee, CupSoda, RotateCcw, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { EmptyState } from '@/components/EmptyState/EmptyState';
import { SettingsSection } from '@/components/SettingsSection/SettingsSection';
import { SlidingList } from '@/components/SlidingList/SlidingList';
import { Button } from '@/components/ui/button';
import { bringBackBrew } from '@/lib/brewActions';
import { useAllBrews } from '@/lib/brews';
import { recipeText } from '@/lib/brewText';
import { useCaffeineEntries } from '@/lib/caffeine';
import { bringBackDrink } from '@/lib/caffeineActions';
import { mgText, servingsText, timeText } from '@/lib/caffeineText';
import { useHour12 } from '@/lib/clock';
import { haptics } from '@/lib/haptics';
import { dayText, unbroken } from '@/lib/historyText';
import { useAwaitingSync } from '@/lib/syncStatus';
import { type Trashed, trashDays, trashed } from '@/lib/trash';
import { useBarZone, useToday } from '@/lib/useCellar';

/** How many are shown at first, and how many more each time: nothing ever leaves by itself. */
const ROWS = 50;

/** Deleted brews and drinks, to bring back once their Undo is gone (docs/spec.md, "Trash"). */
export function Trash() {
  const { brews, isLoading: brewsLoading } = useAllBrews();
  const { entries, isLoading: drinksLoading } = useCaffeineEntries();
  const zone = useBarZone();
  const today = useToday();
  const [count, setCount] = useState(ROWS);
  const items = useMemo(() => trashed(brews, entries), [brews, entries]);
  const days = useMemo(() => trashDays(items.slice(0, count), zone), [items, count, zone]);
  const isAwaited = useAwaitingSync(brewsLoading || drinksLoading, items.length);

  if (isAwaited) return null;
  if (items.length === 0)
    return (
      <EmptyState icon={Trash2} title="The trash is empty">
        Brews and drinks you delete wait here, so you can bring them back.
      </EmptyState>
    );
  return (
    <SlidingList of={days} className="flex flex-col gap-5">
      <p className="px-4 text-muted-foreground text-sm">
        Nothing is removed automatically. A deleted brew goes for good only when you delete its bag
        or brewer.
      </p>
      {days.map(({ date, items }) => (
        <div key={date} data-slide={date}>
          <SettingsSection title={deletedText(date, today)}>
            <ul className="divide-y divide-foreground/[0.06]">
              {items.map((item) => (
                <li key={item.id} data-slide={item.id}>
                  <TrashRow item={item} zone={zone} today={today} />
                </li>
              ))}
            </ul>
          </SettingsSection>
        </div>
      ))}
      {items.length > count && (
        <Button
          data-slide="more"
          variant="ghost"
          className="self-center rounded-full"
          onClick={() => {
            haptics.selection();
            setCount(count + ROWS);
          }}
        >
          Show more
        </Button>
      )}
    </SlidingList>
  );
}

/** "Deleted today", "Deleted yesterday", "Deleted Dec 3". */
function deletedText(date: string, today: string) {
  const day = dayText(date, today);
  return `Deleted ${day === 'Today' || day === 'Yesterday' ? day.toLowerCase() : day}`;
}

/** The focus goes on to the next row, or to the page, rather than away with the button. */
function moveFocusFrom(button: HTMLElement) {
  const all = [...document.querySelectorAll<HTMLElement>('[data-restore]')];
  const at = all.indexOf(button);
  const target = all[at + 1] ?? all[at - 1] ?? document.querySelector('main');
  target?.focus({ preventScroll: true });
}

/** Beside a button a long recipe has little room, so it also breaks after an arrow or a plus. */
const recipeLines = (brew: BrewLog) => unbroken(recipeText(brew)).replace(/([→+])\u00a0/g, '$1 ');

/** A brew's are from its snapshots, so they stay whatever became of its bag and gear. */
function wordsOf(item: Trashed) {
  if (item.kind === 'drink') {
    const { label, consumedAt, caffeineMg } = item.drink;
    const facts = servingsText(item.drink) ?? mgText(caffeineMg);
    return { icon: CupSoda, name: label, roaster: null, at: consumedAt, facts };
  }
  const { brew } = item;
  return {
    icon: Coffee,
    name: brew.snapshotCoffeeName,
    roaster: brew.snapshotRoaster,
    at: brew.brewedAt,
    facts: `${brew.snapshotBrewerName} · ${recipeLines(brew)}`,
  };
}

function TrashRow({ item, zone, today }: { item: Trashed; zone: string; today: string }) {
  useHour12();
  const { icon: Icon, name, roaster, at, facts } = wordsOf(item);
  const when = `${dayText(localDate(at, zone), today)}, ${timeText(at, zone)}`;
  return (
    // At a large font the button goes under what it brings back.
    <div className="flex min-h-14 flex-wrap items-center justify-end gap-x-3 gap-y-2 px-4 py-3">
      <Icon className="size-5 shrink-0 text-muted-foreground" aria-hidden />
      <div className="flex min-w-0 flex-1 basis-[6rlh] flex-col gap-0.5">
        <p className="wrap-anywhere line-clamp-2">
          <span className="font-medium">{name}</span>
          {roaster && <span className="text-muted-foreground text-sm">{` · ${roaster}`}</span>}
        </p>
        <p className="wrap-anywhere text-muted-foreground text-sm tabular-nums">{when}</p>
        <p className="wrap-anywhere text-muted-foreground text-sm tabular-nums">{facts}</p>
      </div>
      <Button
        data-restore=""
        variant="secondary"
        aria-label={`Restore ${name}, ${when}`}
        onClick={(event) => {
          moveFocusFrom(event.currentTarget);
          if (item.kind === 'brew') bringBackBrew(item.id);
          else bringBackDrink(item.id);
        }}
      >
        <RotateCcw aria-hidden /> Restore
      </Button>
    </div>
  );
}
