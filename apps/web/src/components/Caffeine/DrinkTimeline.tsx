import type { CaffeineEntry } from '@dial/shared';
import { caffeineDay } from '@dial/shared/engine/caffeine';
import { dayNumber } from '@dial/shared/engine/days';
import { Coffee, CupSoda } from 'lucide-react';
import { memo, useMemo, useState } from 'react';
import { ListRow } from '@/components/ListRow/ListRow';
import { SectionCard } from '@/components/SectionCard/SectionCard';
import { SlidingList } from '@/components/SlidingList/SlidingList';
import { Button } from '@/components/ui/button';
import { mgText, servingsText, timeText } from '@/lib/caffeineText';
import { type DrinkDay, drinkDays } from '@/lib/caffeineView';
import { agoText, dateText } from '@/lib/cellarText';
import { useHour12 } from '@/lib/clock';
import { haptics } from '@/lib/haptics';

/** The days shown at first, and how many more each time. */
const DAYS = 7;

/** Everything drunk, brews and outside drinks together, newest first, by day. */
export const DrinkTimeline = memo(function DrinkTimeline({
  entries,
  zone,
  today,
  onOpen,
}: {
  entries: readonly CaffeineEntry[];
  zone: string;
  today: string;
  onOpen: (entry: CaffeineEntry) => void;
}) {
  const [count, setCount] = useState(DAYS);
  const { days, hasMore } = useMemo(() => drinkDays(entries, zone, count), [entries, zone, count]);
  return (
    <SlidingList of={days} className="flex flex-col gap-5">
      {days.map((day) => (
        <div key={day.date} data-slide={day.date}>
          <Day day={day} zone={zone} today={today} onOpen={onOpen} />
        </div>
      ))}
      {hasMore && (
        <Button
          data-slide="earlier"
          variant="ghost"
          className="self-center"
          onClick={() => {
            haptics.selection();
            setCount(count + DAYS);
          }}
        >
          Show earlier days
        </Button>
      )}
    </SlidingList>
  );
});

function Day({
  day: { date, entries },
  zone,
  today,
  onOpen,
}: {
  day: DrinkDay;
  zone: string;
  today: string;
  onOpen: (entry: CaffeineEntry) => void;
}) {
  useHour12();
  const isRecent = dayNumber(today) - dayNumber(date) < 2 && date <= today;
  // Whether a past day was over a limit that may have changed since is nobody's business now.
  const { totalMg } = caffeineDay(entries, date, zone, 0);
  return (
    <SectionCard
      flush
      title={isRecent ? agoText(date, today) : dateText(date, today)}
      action={<span className="text-muted-foreground text-sm tabular-nums">{mgText(totalMg)}</span>}
    >
      {entries.map((entry) => (
        <div key={entry.id} data-slide={entry.id}>
          <ListRow
            icon={entry.source === 'brew' ? Coffee : CupSoda}
            title={entry.label}
            subtitle={[timeText(entry.consumedAt, zone), servingsText(entry)]
              .filter(Boolean)
              .join(' · ')}
            trailing={mgText(entry.caffeineMg * entry.servings)}
            onPress={() => {
              haptics.toggle();
              onOpen(entry);
            }}
          />
        </div>
      ))}
    </SectionCard>
  );
}
