import { ChevronRight } from 'lucide-react';
import { Badge } from '@/components/Badge/Badge';
import { BagWeight, WeightBar } from '@/components/WeightBar/WeightBar';
import type { BagFacts } from '@/lib/bagFacts';
import { dateText, instantText, STATUS_NAMES } from '@/lib/cellarText';
import { openDetail, openedDetail } from '@/lib/detailView';
import { cn } from '@/lib/utils';

/** A bag's freshness with its age: "Peak · 12d", or "Opened 5d" for an undated one. */
export function FreshnessBadge({ facts: { badge } }: { facts: BagFacts }) {
  return (
    <Badge tone={badge.kind}>
      {badge.ageDays === null ? badge.label : `${badge.label} · ${badge.ageDays}d`}
    </Badge>
  );
}

/** What state a bag is in and since when: "Open since Dec 17". */
export function bagStatusText(
  { bag, open }: BagFacts,
  { zone, today }: { zone: string; today: string },
) {
  const name = STATUS_NAMES[bag.status];
  const [first] = open;
  if (bag.status === 'finished' && bag.finishedAt)
    return `${name} ${instantText(bag.finishedAt, zone, today)}`;
  if (bag.status === 'frozen' && first)
    return `${name} since ${instantText(first.frozenAt, zone, today)}`;
  if (bag.status === 'active' && bag.openedDate)
    return `${name} since ${dateText(bag.openedDate, today)}`;
  return name;
}

/**
 * A bag in a list under its coffee: what is left of it, how fresh it is, and since when it is in
 * use. The whole row opens it.
 */
export function BagRow({
  facts,
  zone,
  today,
  cupCost,
}: {
  facts: BagFacts;
  zone: string;
  today: string;
  /** Of `useCupCosts`. */
  cupCost: string | undefined;
}) {
  const { bag, openedDays } = facts;
  const isOpen = openedDetail.use()?.id === bag.id;
  const line = [
    bagStatusText(facts, { zone, today }),
    bag.roastDate && `Roasted ${dateText(bag.roastDate, today)}`,
    // The badge of an unopened one says it already.
    !bag.roastDate && openedDays !== null && 'No roast date',
    cupCost && `${cupCost} a cup`,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <button
      type="button"
      data-bag={bag.id}
      aria-current={isOpen || undefined}
      onClick={() => openDetail({ kind: 'bag', id: bag.id })}
      className={cn(
        'flex min-h-14 w-full min-w-0 items-center gap-3 px-4 py-3 text-left outline-none transition-colors hover:bg-foreground/[0.03] focus-visible:ring-[3px] focus-visible:ring-ring/60 focus-visible:ring-inset',
        isOpen && 'bg-foreground/[0.05]',
      )}
    >
      <span className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
          <BagWeight facts={facts} />
          {bag.status !== 'finished' && <FreshnessBadge facts={facts} />}
        </span>
        {bag.status !== 'finished' && <WeightBar facts={facts} />}
        <span className="text-muted-foreground text-sm tabular-nums">{line}</span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
    </button>
  );
}
