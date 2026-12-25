import type { CaffeineEntry } from '@dial/shared';
import { localDate } from '@dial/shared/engine/days';
import { useCallback, useState } from 'react';
import {
  AddDrinkSheet,
  type AddDrinkStart,
  QuickAddButtons,
} from '@/components/CaffeineQuickAdd/CaffeineQuickAdd';
import { useCaffeineEntries } from '@/lib/caffeine';
import { useCaffeineToday } from '@/lib/useCaffeineToday';
import { useBarZone, useToday } from '@/lib/useCellar';
import { CaffeineOutlook } from './CaffeineOutlook';
import { CaffeineToday } from './CaffeineToday';
import { DrinkSheet, type OpenDrink } from './DrinkSheet';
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
  const [open, setOpen] = useState<OpenDrink | null>(null);
  const [adding, setAdding] = useState<AddDrinkStart | null>(null);
  const openDrink = useCallback((before: CaffeineEntry) => setOpen({ before }), []);
  const isHere = (id: string) => entries.some((each) => each.id === id && each.deletedAt === null);
  // Deleted on another device. Undo there must not open it here again.
  if (open && !isHere(open.before.id)) setOpen(null);

  if (isAwaited) return null;
  const newest = entries.find(({ deletedAt }) => deletedAt === null);
  return (
    <div className="@container pb-2">
      <div className="grid @min-[24rlh]:grid-cols-2 items-start gap-x-5 gap-y-6">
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
            <QuickAddButtons onDetails={(choice) => setAdding({ choice })} />
          </section>
          <DrinkTimeline entries={entries} zone={zone} today={today} onOpen={openDrink} />
        </div>
      </div>
      <AddDrinkSheet start={adding} onReopen={setAdding} onClose={() => setAdding(null)} />
      <DrinkSheet drink={open} onReopen={setOpen} onClose={() => setOpen(null)} />
    </div>
  );
}
