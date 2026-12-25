import type { BrewHistory } from '@dial/shared/engine/history';
import { ChevronRight } from 'lucide-react';
import { LastBrew } from '@/components/BarCard/BrewerRow';
import { BottomSheet } from '@/components/BottomSheet/BottomSheet';
import { type BarBag, brewerRow } from '@/lib/barView';
import { useOpenBrew } from '@/lib/brewPage';
import { haptics } from '@/lib/haptics';

/**
 * Picks a brewer that a bag's card has no row for, with the grind to start at and what that is based
 * on. A tap starts the brew.
 */
export function BrewerPicker({
  open,
  bag,
  history,
  onClose,
}: {
  open: boolean;
  /** The last one stays while the sheet slides away. */
  bag: BarBag | null;
  history: BrewHistory;
  onClose: () => void;
}) {
  const openBrew = useOpenBrew();
  if (!bag) return null;
  const { facts, others } = bag;
  return (
    <BottomSheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={`Brew ${facts.coffee.name} with`}
    >
      <ul className="-mx-2 flex flex-col pb-1">
        {others.map((brewer) => (
          <li key={brewer.id}>
            <button
              type="button"
              onClick={() => {
                haptics.toggle();
                onClose();
                openBrew({ bag: facts.bag.id, brewer: brewer.id });
              }}
              className="flex min-h-14 w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left outline-none transition-colors hover:bg-foreground/[0.04] focus-visible:ring-[3px] focus-visible:ring-ring/60"
            >
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="wrap-anywhere font-medium">{brewer.name}</span>
                <LastBrew row={brewerRow(facts, brewer, history, Date.now())} />
              </span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </BottomSheet>
  );
}
