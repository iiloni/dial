import { ChevronDown, Snowflake, Thermometer } from 'lucide-react';
import { useId, useState } from 'react';
import { FreshnessBadge } from '@/components/BagRow/BagRow';
import { LastBrew } from '@/components/BarCard/BrewerRow';
import { Button } from '@/components/ui/button';
import { BagWeight } from '@/components/WeightBar/WeightBar';
import type { BarBag } from '@/lib/barView';
import { useOpenBrew } from '@/lib/brewPage';
import { openCellarSheet } from '@/lib/cellarSheets';
import { openDetail } from '@/lib/detailView';
import { haptics } from '@/lib/haptics';
import { cn } from '@/lib/utils';

/**
 * The bags whose beans are all in the freezer, folded into one row (docs/spec.md, "Bar"). Unfolded
 * from the start where there is nothing else to brew.
 */
export function FrozenBags({ bags, alone }: { bags: readonly BarBag[]; alone: boolean }) {
  const id = useId();
  const [chosen, setChosen] = useState<boolean | null>(null);
  const unfolded = chosen ?? alone;
  if (bags.length === 0) return null;
  return (
    <section
      aria-label="In the freezer"
      className="@container min-w-0 overflow-hidden rounded-2xl border bg-card text-card-foreground"
    >
      <button
        type="button"
        aria-expanded={unfolded}
        aria-controls={unfolded ? id : undefined}
        onClick={() => {
          haptics.selection();
          setChosen(!unfolded);
        }}
        className="flex min-h-14 w-full items-center gap-3 px-4 text-left outline-none transition-colors hover:bg-foreground/[0.03] focus-visible:ring-[3px] focus-visible:ring-ring/60 focus-visible:ring-inset"
      >
        <Snowflake className="size-5 shrink-0 text-fresh-frozen" aria-hidden />
        <span className="min-w-0 flex-1 font-medium">In the freezer</span>
        <span className="text-muted-foreground tabular-nums">{bags.length}</span>
        <ChevronDown
          className={cn(
            'size-5 shrink-0 text-muted-foreground transition-transform duration-200',
            unfolded && 'rotate-180',
          )}
          aria-hidden
        />
      </button>
      {unfolded && (
        <ul id={id} className="divide-y border-t">
          {bags.map((bag) => (
            <FrozenBag key={bag.facts.bag.id} bag={bag} />
          ))}
        </ul>
      )}
    </section>
  );
}

function FrozenBag({ bag: { facts, rows } }: { bag: BarBag }) {
  const openBrew = useOpenBrew();
  const { bag, coffee, open } = facts;
  const [portion] = open;
  const [row] = rows;
  return (
    <li className="flex flex-col gap-3 px-4 py-3 @min-[21.3rlh]:flex-row @min-[21.3rlh]:items-center">
      <button
        type="button"
        onClick={() => openDetail({ kind: 'bag', id: bag.id })}
        className="-mx-2 flex min-w-0 flex-1 flex-col gap-1 rounded-xl px-2 py-1 text-left outline-none transition-colors hover:bg-foreground/[0.03] focus-visible:ring-[3px] focus-visible:ring-ring/60"
      >
        <span className="wrap-anywhere line-clamp-2 font-medium leading-snug">{coffee.name}</span>
        <span className="flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <BagWeight facts={facts} />
          <FreshnessBadge facts={facts} />
        </span>
        {row && (
          <span className="flex flex-col gap-0.5 text-sm">
            <span className="wrap-anywhere">{row.brewer.name}</span>
            <LastBrew row={row} />
          </span>
        )}
      </button>
      <span className="flex shrink-0 flex-wrap gap-2 *:flex-1">
        {portion && (
          <Button
            variant="secondary"
            className="rounded-xl"
            aria-label={`Thaw ${coffee.name}`}
            onClick={() => openCellarSheet({ kind: 'thaw', id: portion.id })}
          >
            <Thermometer aria-hidden />
            Thaw
          </Button>
        )}
        {row && (
          <Button
            variant="secondary"
            className="rounded-xl"
            aria-label={`Brew from frozen: ${coffee.name} with ${row.brewer.name}`}
            onClick={() => {
              haptics.toggle();
              openBrew({ bag: bag.id, brewer: row.brewer.id });
            }}
          >
            Brew from frozen
          </Button>
        )}
      </span>
    </li>
  );
}
