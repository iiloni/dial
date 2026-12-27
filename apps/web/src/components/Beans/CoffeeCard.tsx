import type { Coffee } from '@dial/shared';
import { ChevronDown, ChevronRight, Plus } from 'lucide-react';
import { useState } from 'react';
import { BagRow } from '@/components/BagRow/BagRow';
import { Collapse } from '@/components/Collapse/Collapse';
import { PressButton } from '@/components/PressButton/PressButton';
import type { BagFacts } from '@/lib/bagFacts';
import { openCellarSheet } from '@/lib/cellarSheets';
import { coffeeLine, plural } from '@/lib/cellarText';
import type { CoffeeGroup } from '@/lib/cellarView';
import { openDetail, openedDetail } from '@/lib/detailView';
import { haptics } from '@/lib/haptics';
import { cn } from '@/lib/utils';

const row = 'flex w-full min-w-0 items-center gap-2 px-4 focus-visible:ring-inset';

/** Plain words, as every tasting note is (docs/branding.md, "Rules"). */
export function TastingNotes({ coffee }: { coffee: Pick<Coffee, 'tastingNotes'> }) {
  if (coffee.tastingNotes.length === 0) return null;
  return (
    <span className="flex flex-wrap gap-1.5">
      {coffee.tastingNotes.map((note) => (
        <span
          key={note}
          className="wrap-anywhere rounded-lg bg-foreground/[0.05] px-2 py-0.5 text-foreground/80 text-xs leading-5"
        >
          {note}
        </span>
      ))}
    </span>
  );
}

/**
 * A coffee with its bags: beside each other where there is room, and the bags under it where not.
 * Finished ones are folded, and one without a bag in use offers the next.
 */
export function CoffeeCard({
  group: { coffee, bags, finished },
  zone,
  today,
  cupCosts,
  showFinished,
}: {
  group: CoffeeGroup;
  zone: string;
  today: string;
  cupCosts: ReadonlyMap<string, string>;
  /** Whether finished bags are what is looked for. */
  showFinished: boolean;
}) {
  const [unfolded, setUnfolded] = useState(false);
  const isOpen = openedDetail.use()?.id === coffee.id;
  const line = coffeeLine(coffee);
  const bagRow = (facts: BagFacts) => (
    <div key={facts.bag.id} data-slide={facts.bag.id}>
      <BagRow facts={facts} zone={zone} today={today} cupCost={cupCosts.get(facts.bag.id)} />
    </div>
  );
  return (
    <article
      aria-label={coffee.name}
      data-slide-card=""
      className="grid min-w-0 overflow-hidden rounded-2xl border bg-card text-card-foreground @min-[24rlh]:grid-cols-[2fr_3fr]"
    >
      <PressButton
        aria-current={isOpen || undefined}
        onClick={() => openDetail({ kind: 'coffee', id: coffee.id })}
        className={cn(
          row,
          'min-h-14 py-3 @min-[24rlh]:items-start',
          isOpen && 'bg-foreground/[0.05]',
        )}
      >
        <span className="flex min-w-0 flex-1 flex-col gap-1.5">
          <span className="flex flex-col">
            <span className="wrap-anywhere font-display font-semibold text-lg leading-snug">
              {coffee.name}
            </span>
            {line && <span className="wrap-anywhere text-muted-foreground text-sm">{line}</span>}
          </span>
          <TastingNotes coffee={coffee} />
        </span>
        <ChevronRight
          className="size-4 shrink-0 text-muted-foreground @min-[24rlh]:mt-1.5"
          aria-hidden
        />
      </PressButton>
      <div className="flex min-w-0 flex-col divide-y border-t @min-[24rlh]:border-t-0 @min-[24rlh]:border-l">
        {bags.map(bagRow)}
        {bags.length === 0 && coffee.archivedAt === null && (
          <div data-slide={`new bag of ${coffee.id}`}>
            <PressButton
              aria-label={`New bag of ${coffee.name}`}
              onClick={() => openCellarSheet({ kind: 'newBag', coffeeId: coffee.id })}
              className={cn(row, 'min-h-11 font-medium text-brand text-sm')}
            >
              <Plus className="size-4" aria-hidden />
              New bag
            </PressButton>
          </div>
        )}
        {showFinished
          ? finished.map(bagRow)
          : finished.length > 0 && (
              <div data-slide={`finished of ${coffee.id}`}>
                <PressButton
                  aria-expanded={unfolded}
                  onClick={() => {
                    haptics.selection();
                    setUnfolded(!unfolded);
                  }}
                  className={cn(row, 'min-h-11 text-muted-foreground text-sm tabular-nums')}
                >
                  {plural(finished.length, 'finished', 'finished')}
                  <ChevronDown
                    className={cn(
                      'size-4 transition-transform duration-200',
                      unfolded && 'rotate-180',
                    )}
                    aria-hidden
                  />
                </PressButton>
                <Collapse open={unfolded}>
                  <div className="divide-y border-t">{finished.map(bagRow)}</div>
                </Collapse>
              </div>
            )}
      </div>
    </article>
  );
}
