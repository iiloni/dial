import type { BrewLog } from '@dial/shared';
import { memo } from 'react';
import { Rating } from '@/components/Rating/Rating';
import { TasteMark } from '@/components/TasteMark/TasteMark';
import { recipeText } from '@/lib/brewText';
import { openDetail } from '@/lib/detailView';
import { haptics } from '@/lib/haptics';
import { brewFactsText, unbroken } from '@/lib/historyText';
import { cn } from '@/lib/utils';

/**
 * A brew in a list, in a flush `SectionCard`, as it was logged: what it was made of and with, the
 * recipe, how it tasted, and what it took. A tap opens it.
 */
export const BrewRow = memo(function BrewRow({
  brew,
  when,
  currency,
  isOpen = false,
  ofBag = false,
}: {
  brew: BrewLog;
  /** Its time under a date, or its date. */
  when: string;
  /** Of its bag's price. */
  currency: string | undefined;
  /** Open beside the list. */
  isOpen?: boolean;
  /** In a list of one bag, which needs no name on every row. */
  ofBag?: boolean;
}) {
  const { snapshotCoffeeName, snapshotRoaster, snapshotBrewerName, rating } = brew;
  return (
    <button
      type="button"
      aria-current={isOpen || undefined}
      onClick={() => {
        haptics.toggle();
        openDetail({ kind: 'brew', id: brew.id });
      }}
      className={cn(
        'flex w-full min-w-0 items-start gap-3 px-4 py-3 text-left outline-none transition-colors hover:bg-foreground/[0.03] focus-visible:ring-[3px] focus-visible:ring-ring/60 focus-visible:ring-inset',
        isOpen && 'bg-foreground/[0.05]',
      )}
    >
      <TasteMark
        taste={brew.tasteBucket}
        frozen={brew.groundFrozen}
        className="mt-[calc((1lh-1rem)/2)]"
      />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-start gap-3">
          <span className="wrap-anywhere line-clamp-2 min-w-0 flex-1">
            <span className="font-medium">{ofBag ? snapshotBrewerName : snapshotCoffeeName}</span>
            {!ofBag && snapshotRoaster && (
              <span className="text-muted-foreground text-sm">{` · ${snapshotRoaster}`}</span>
            )}
          </span>
          <span className="shrink-0 text-muted-foreground text-sm tabular-nums leading-6">
            {when}
          </span>
        </span>
        <span className="flex items-start gap-3 text-sm">
          <span className="min-w-0 flex-1 tabular-nums">{unbroken(recipeText(brew))}</span>
          {rating !== null && (
            <span className="shrink-0 text-muted-foreground">
              <Rating rating={rating} />
            </span>
          )}
        </span>
        <span className="wrap-anywhere text-muted-foreground text-sm tabular-nums">
          {!ofBag && `${snapshotBrewerName} · `}
          {unbroken(brewFactsText(brew, currency))}
        </span>
      </span>
    </button>
  );
});
