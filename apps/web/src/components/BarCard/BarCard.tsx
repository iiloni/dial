import { ChevronDown, Plus } from 'lucide-react';
import { useId } from 'react';
import { FreshnessBadge } from '@/components/BagRow/BagRow';
import { Button } from '@/components/ui/button';
import { BagWeight, WeightBar } from '@/components/WeightBar/WeightBar';
import { finishBag } from '@/lib/bagActions';
import type { BarBag } from '@/lib/barView';
import { gramsText } from '@/lib/cellarText';
import { openDetail, openedDetail } from '@/lib/detailView';
import { haptics } from '@/lib/haptics';
import { moneyText } from '@/lib/money';
import { cn } from '@/lib/utils';
import { BrewerRowItem } from './BrewerRow';

const PRESS =
  'w-full min-w-0 text-left outline-none transition-colors hover:bg-foreground/[0.03] focus-visible:ring-[3px] focus-visible:ring-ring/60 focus-visible:ring-inset';

type Props = {
  bag: BarBag;
  /** Opens the picker of the brewers that have no row. */
  onAnother: () => void;
};

/**
 * An open bag on the Bar (docs/spec.md, "Bar"): what is left of it, how fresh it is, and a row for
 * each brewer that makes the last recipe again. The brewers stand beside the bag where the card has
 * the width. Its top opens the bag.
 */
export function BarCard({ bag, onAnother }: Props) {
  const { coffee } = bag.facts;
  return (
    <article
      aria-label={coffee.name}
      data-bar-bag={bag.facts.bag.id}
      className="@container min-w-0 overflow-hidden rounded-2xl border bg-card text-card-foreground"
    >
      <CardBody bag={bag} onAnother={onAnother} named />
    </article>
  );
}

/**
 * The same bag in one line, which opens into the rest of the card: how Guided shows every bag but the
 * first.
 */
export function BarLine({
  bag,
  onAnother,
  expanded,
  onToggle,
}: Props & { expanded: boolean; onToggle: () => void }) {
  const id = useId();
  const { facts } = bag;
  const { coffee, frozen } = facts;
  const { remainingWeightGrams: counter } = facts.bag;
  return (
    <article
      aria-label={coffee.name}
      data-bar-bag={facts.bag.id}
      className="@container min-w-0 overflow-hidden rounded-2xl border bg-card text-card-foreground"
    >
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={expanded ? id : undefined}
        onClick={() => {
          haptics.selection();
          onToggle();
        }}
        className={cn(PRESS, 'flex min-h-14 items-center gap-3 px-4 py-2')}
      >
        <span className="min-w-0 flex-1 truncate font-medium">{coffee.name}</span>
        {!expanded && (
          <>
            <span className="shrink-0 font-semibold tabular-nums">
              {counter > 0 ? gramsText(counter) : 'Empty'}
              {frozen > 0 && <span className="sr-only"> and {gramsText(frozen)} frozen</span>}
            </span>
            <span className="@max-sm:hidden">
              <FreshnessBadge facts={facts} />
            </span>
          </>
        )}
        <ChevronDown
          className={cn(
            'size-5 shrink-0 text-muted-foreground transition-transform duration-200',
            expanded && 'rotate-180',
          )}
          aria-hidden
        />
      </button>
      {expanded && (
        <div id={id} className="border-t">
          <CardBody bag={bag} onAnother={onAnother} />
        </div>
      )}
    </article>
  );
}

function CardBody({
  bag: { facts, rows, others, cupCents },
  onAnother,
  named,
}: Props & { named?: boolean }) {
  const { bag, coffee } = facts;
  const isOpen = openedDetail.use()?.id === bag.id;
  const isEmpty = bag.remainingWeightGrams === 0;
  return (
    <div className="grid @lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <button
        type="button"
        aria-current={isOpen || undefined}
        aria-label={named ? undefined : `Open the bag of ${coffee.name}`}
        onClick={() => openDetail({ kind: 'bag', id: bag.id })}
        className={cn(
          PRESS,
          'flex flex-col gap-2.5 px-4 py-3.5 short:gap-2 short:py-2.5',
          isOpen && 'bg-foreground/[0.05]',
        )}
      >
        {named && (
          <span className="flex w-full items-start justify-between gap-3">
            <span className="flex min-w-0 flex-col">
              <span className="wrap-anywhere line-clamp-2 font-display font-semibold text-lg leading-snug">
                {coffee.name}
              </span>
              {coffee.roaster && (
                <span className="truncate text-muted-foreground text-sm">{coffee.roaster}</span>
              )}
            </span>
            <FreshnessBadge facts={facts} />
          </span>
        )}
        <span className="flex w-full flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          {isEmpty ? (
            <span className="font-display font-semibold text-4xl leading-tight tracking-[-0.02em]">
              Empty
            </span>
          ) : (
            <BagWeight large facts={facts} />
          )}
          {!named && <FreshnessBadge facts={facts} />}
          {cupCents !== null && (
            <span className="text-muted-foreground text-sm tabular-nums">
              {moneyText(cupCents, bag.currency)} a cup
            </span>
          )}
        </span>
        <WeightBar facts={facts} />
      </button>
      <div className="flex min-w-0 flex-col divide-y border-t @lg:border-t-0 @lg:border-l">
        {isEmpty && (
          <div className="flex min-h-16 items-center gap-3 py-2 pr-3 pl-4">
            <span className="min-w-0 flex-1 text-muted-foreground text-sm">
              Nothing left on the counter.
            </span>
            <Button className="h-12 rounded-xl" onClick={() => finishBag(bag.id)}>
              Finish bag
            </Button>
          </div>
        )}
        {rows.length > 0 && (
          <ul aria-label="Brewers" className="divide-y">
            {rows.map((row, index) => (
              <BrewerRowItem
                key={row.brewer.id}
                bagId={bag.id}
                coffee={coffee.name}
                row={row}
                main={index === 0 && !isEmpty}
              />
            ))}
          </ul>
        )}
        {rows.length > 0 && others.length > 0 && (
          <button
            type="button"
            aria-label={`Another brewer for ${coffee.name}`}
            onClick={() => {
              haptics.toggle();
              onAnother();
            }}
            className={cn(
              PRESS,
              'flex min-h-12 items-center gap-2 px-4 font-medium text-brand text-sm',
            )}
          >
            <Plus className="size-4" aria-hidden />
            Another brewer
          </button>
        )}
      </div>
    </div>
  );
}
