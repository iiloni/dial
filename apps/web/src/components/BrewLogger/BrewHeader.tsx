import type { Brewer, Grinder } from '@dial/shared';
import { Check } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { BottomSheet } from '@/components/BottomSheet/BottomSheet';
import type { BagFacts } from '@/lib/bagFacts';
import { beansText } from '@/lib/cellarText';
import { haptics } from '@/lib/haptics';
import { cn } from '@/lib/utils';

export const ARCHETYPE_NAMES = {
  espresso: 'Espresso',
  pour_over: 'Pour-over',
  immersion: 'Immersion',
  stovetop: 'Stovetop',
  custom: 'Custom',
} as const;

type Part = 'bag' | 'brewer' | 'grinder';
type Row = { id: string | null; name: string; line: string };

function bagLine({ bag, frozen, badge }: BagFacts) {
  const age = badge.ageDays === null ? badge.label : `${badge.label} · ${badge.ageDays}d`;
  return `${beansText(bag.remainingWeightGrams, frozen)} · ${age}`;
}

/**
 * What is brewed with what: the bag with what is left of it and its age, the brewer and the grinder,
 * side by side so that the fields start high on a short phone. A tap on one changes it.
 */
export function BrewHeader({
  facts,
  brewer,
  grinder,
  bags,
  brewers,
  grinders,
  onBag,
  onBrewer,
  onGrinder,
}: {
  /** Null for one that has to be picked. */
  facts: BagFacts | null;
  brewer: Brewer | null;
  /** Null for coffee that was bought ground, and left out while there is no brew to grind for. */
  grinder?: Grinder | null;
  /** Those to pick from. */
  bags: readonly BagFacts[];
  brewers: readonly Brewer[];
  grinders: readonly Grinder[];
  onBag: (facts: BagFacts) => void;
  onBrewer: (brewer: Brewer) => void;
  onGrinder: (grinder: Grinder | null) => void;
}) {
  // The last one stays drawn while its sheet slides away.
  const [picking, setPicking] = useState<{ part: Part; open: boolean }>({
    part: 'bag',
    open: false,
  });
  const pick = (part: Part) => {
    haptics.toggle();
    setPicking({ part, open: true });
  };

  const lists: Record<Part, { title: string; chosen: string | null | undefined; rows: Row[] }> = {
    bag: {
      title: 'Which bag?',
      chosen: facts?.bag.id,
      rows: bags.map((each) => ({
        id: each.bag.id,
        name: each.coffee.name,
        line: [each.coffee.roaster, bagLine(each)].filter(Boolean).join(' · '),
      })),
    },
    brewer: {
      title: 'Which brewer?',
      chosen: brewer?.id,
      rows: brewers.map(({ id, name, archetype }) => ({
        id,
        name,
        line: ARCHETYPE_NAMES[archetype],
      })),
    },
    grinder: {
      title: 'Which grinder?',
      chosen: grinder?.id ?? null,
      rows: [
        ...grinders.map(({ id, name, brand, model }) => ({
          id,
          name,
          line: [brand, model].filter(Boolean).join(' '),
        })),
        { id: null, name: 'No grinder', line: 'Bought ground' },
      ],
    },
  };

  function choose({ id }: Row) {
    haptics.selection();
    setPicking({ ...picking, open: false });
    if (id === lists[picking.part].chosen) return;
    const bag = bags.find((each) => each.bag.id === id);
    const nextBrewer = brewers.find((each) => each.id === id);
    if (picking.part === 'bag' && bag) onBag(bag);
    else if (picking.part === 'brewer' && nextBrewer) onBrewer(nextBrewer);
    else if (picking.part === 'grinder') onGrinder(grinders.find((each) => each.id === id) ?? null);
  }

  const { title, chosen, rows } = lists[picking.part];
  return (
    <>
      <div className="flex overflow-hidden rounded-2xl border bg-card">
        <Picked
          part="Bag"
          className="flex-[1.5]"
          name={facts?.coffee.name}
          line={facts && bagLine(facts)}
          onPress={() => pick('bag')}
        />
        <Picked
          part="Brewer"
          name={brewer?.name}
          line={brewer && ARCHETYPE_NAMES[brewer.archetype]}
          onPress={() => pick('brewer')}
        />
        {grinder !== undefined && (
          <Picked
            part="Grinder"
            name={grinder?.name ?? 'No grinder'}
            line={grinder ? 'Grinder' : 'Bought ground'}
            onPress={() => pick('grinder')}
          />
        )}
      </div>
      <BottomSheet
        open={picking.open}
        onOpenChange={(open) => setPicking({ ...picking, open })}
        title={title}
      >
        <ul className="-mx-2 flex flex-col pb-1">
          {rows.map((row) => (
            <li key={row.id}>
              <button
                type="button"
                aria-pressed={row.id === chosen}
                onClick={() => choose(row)}
                className="flex min-h-14 w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left outline-none transition-colors hover:bg-foreground/[0.04] focus-visible:ring-[3px] focus-visible:ring-ring/60"
              >
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="wrap-anywhere font-medium">{row.name}</span>
                  {row.line && (
                    <span className="text-muted-foreground text-sm tabular-nums">{row.line}</span>
                  )}
                </span>
                {row.id === chosen && <Check className="size-5 shrink-0 text-brand" aria-hidden />}
              </button>
            </li>
          ))}
        </ul>
      </BottomSheet>
    </>
  );
}

function Picked({
  part,
  name,
  line,
  onPress,
  className,
}: {
  part: string;
  name: string | undefined;
  line: ReactNode;
  onPress: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onPress}
      className={cn(
        'flex min-h-14 min-w-0 flex-1 flex-col justify-center border-l px-3 py-1.5 text-left outline-none transition-colors first:border-l-0 hover:bg-foreground/[0.03] focus-visible:ring-[3px] focus-visible:ring-ring/60 focus-visible:ring-inset',
        className,
      )}
    >
      <span className="sr-only">{part}: </span>
      <span className={cn('truncate font-medium', !name && 'text-brand')}>
        {name ?? `Pick a ${part.toLowerCase()}`}
      </span>
      {line && <span className="truncate text-muted-foreground text-xs tabular-nums">{line}</span>}
    </button>
  );
}
