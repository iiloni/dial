import type { CaffeineDay } from '@dial/shared/engine/caffeine';
import { roundTo } from '@dial/shared/engine/rounding';
import { SectionCard } from '@/components/SectionCard/SectionCard';
import { mgText } from '@/lib/caffeineText';
import { cn } from '@/lib/utils';

/** Today's total against the limit. Past it, the words say so and the bar shows where it was. */
export function CaffeineToday({
  day: { totalMg, remainingMg, overMg, state },
  limitMg,
  hasDrinks,
}: {
  day: CaffeineDay;
  limitMg: number;
  /** Something was logged today, if only a brew for somebody else. */
  hasDrinks: boolean;
}) {
  const isOver = state === 'over';
  const rest = !isOver
    ? `${mgText(remainingMg)} left`
    : roundTo(overMg, 0) > 0
      ? `${mgText(overMg)} over`
      : 'Just over';
  // Past the limit the whole bar is the total, with a gap where the limit is.
  const most = Math.max(limitMg, totalMg);
  const share = (mg: number) => `${most > 0 ? (mg / most) * 100 : 0}%`;
  return (
    <SectionCard>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h3 className="font-medium tabular-nums">
            {hasDrinks ? (
              <>
                <span className="font-semibold text-2xl">{mgText(totalMg)}</span> of{' '}
                {mgText(limitMg)} today
              </>
            ) : (
              <span className="font-display font-semibold text-xl tracking-[-0.01em]">
                Nothing yet today
              </span>
            )}
          </h3>
          <p
            className={cn(
              'font-medium text-sm tabular-nums',
              isOver ? 'text-caffeine-over' : 'text-muted-foreground',
            )}
          >
            {rest}
          </p>
        </div>
        <div
          // The words around it say all that it does.
          aria-hidden
          className="relative h-3 overflow-hidden rounded-full bg-foreground/[0.09]"
        >
          <div
            className={cn(
              'h-full rounded-full transition-[width] duration-300 ease-emphasized',
              isOver ? 'bg-caffeine-over' : 'bg-brand',
            )}
            style={{ width: share(totalMg) }}
          />
          {isOver && limitMg > 0 && (
            <span
              className="-translate-x-1/2 absolute inset-y-0 w-0.5 bg-card"
              style={{ left: share(limitMg) }}
            />
          )}
        </div>
      </div>
    </SectionCard>
  );
}
