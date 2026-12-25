import { localDate } from '@dial/shared/engine/days';
import { useState } from 'react';
import {
  AddDrinkSheet,
  type DrinkChoice,
  QuickAddButtons,
} from '@/components/CaffeineQuickAdd/CaffeineQuickAdd';
import { useCaffeineEntries } from '@/lib/caffeine';
import { useCaffeineToday } from '@/lib/useCaffeineToday';
import { useBarZone, useToday } from '@/lib/useCellar';
import { CaffeineOutlook } from './CaffeineOutlook';
import { CaffeineToday } from './CaffeineToday';
import { DrinkSheet } from './DrinkSheet';
import { DrinkTimeline } from './DrinkTimeline';

/**
 * The Caffeine tab of Insights (docs/spec.md, "Caffeine"). Where there is room, as on an unfolded
 * phone, the day and its curve stand beside the drinks they are made of.
 */
export function Caffeine() {
  const { entries } = useCaffeineEntries();
  const { limitMg, isAwaited, ...day } = useCaffeineToday();
  const zone = useBarZone();
  const today = useToday();
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState<DrinkChoice | null>(null);
  // What the form starts from stays while the sheet closes.
  const [start, setStart] = useState<DrinkChoice>('custom');

  if (isAwaited) return null;
  const newest = entries.find(({ deletedAt }) => deletedAt === null);
  const open = entries.find(({ id, deletedAt }) => id === openId && deletedAt === null) ?? null;
  return (
    <div className="@container pb-2">
      <div className="grid @min-[36rem]:grid-cols-2 items-start gap-x-5 gap-y-6">
        <div className="flex min-w-0 flex-col gap-5">
          <CaffeineToday
            day={day}
            limitMg={limitMg}
            hasDrinks={newest !== undefined && localDate(newest.consumedAt, zone) >= today}
          />
          <CaffeineOutlook entries={entries} zone={zone} today={today} />
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          <section aria-label="Add a drink">
            <QuickAddButtons
              onDetails={(choice) => {
                setStart(choice);
                setAdding(choice);
              }}
            />
          </section>
          <DrinkTimeline entries={entries} zone={zone} today={today} onOpen={setOpenId} />
        </div>
      </div>
      <AddDrinkSheet open={adding !== null} start={start} onClose={() => setAdding(null)} />
      <DrinkSheet entry={open} onClose={() => setOpenId(null)} />
    </div>
  );
}
