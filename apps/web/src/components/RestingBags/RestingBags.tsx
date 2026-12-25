import { FreshnessBadge } from '@/components/BagRow/BagRow';
import { SectionCard } from '@/components/SectionCard/SectionCard';
import { Button } from '@/components/ui/button';
import { BagWeight } from '@/components/WeightBar/WeightBar';
import { openBag } from '@/lib/bagActions';
import type { BagFacts } from '@/lib/bagFacts';
import { openDetail } from '@/lib/detailView';

/** Bags nobody has opened yet, to open one of: shown while none is open. */
export function RestingBags({ bags }: { bags: readonly BagFacts[] }) {
  if (bags.length === 0) return null;
  return (
    <SectionCard title="Open a bag" flush>
      {bags.map((facts, index) => {
        const { bag, coffee } = facts;
        return (
          <div key={bag.id} className="flex items-center gap-3 py-2 pr-3 pl-4">
            <button
              type="button"
              onClick={() => openDetail({ kind: 'bag', id: bag.id })}
              className="-ml-2 flex min-h-12 min-w-0 flex-1 flex-col gap-1.5 rounded-xl px-2 py-1 text-left outline-none transition-colors hover:bg-foreground/[0.03] focus-visible:ring-[3px] focus-visible:ring-ring/60"
            >
              <span className="wrap-anywhere line-clamp-2 font-medium leading-snug">
                {coffee.name}
              </span>
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <BagWeight facts={facts} />
                <FreshnessBadge facts={facts} />
              </span>
            </button>
            <Button
              variant={index === 0 ? 'default' : 'secondary'}
              className="h-12 min-w-20 rounded-xl text-base"
              aria-label={`Open ${coffee.name}`}
              onClick={() => openBag(bag.id)}
            >
              Open
            </Button>
          </div>
        );
      })}
    </SectionCard>
  );
}
