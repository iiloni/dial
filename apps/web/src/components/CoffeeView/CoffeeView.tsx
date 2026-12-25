import type { Coffee } from '@dial/shared';
import { Archive, ArchiveRestore, Pencil, Plus, Trash2 } from 'lucide-react';
import { useMemo } from 'react';
import { BagRow } from '@/components/BagRow/BagRow';
import { TastingNotes } from '@/components/Beans/CoffeeCard';
import type { DetailViewProps } from '@/components/DetailHost/detailViews';
import { MissingDetail } from '@/components/DetailHost/detailViews';
import { DetailRows, NotesCard } from '@/components/DetailRows/DetailRows';
import { DetailView } from '@/components/DetailView/DetailView';
import { DriftLink } from '@/components/Drift/DriftLink';
import { IconButton } from '@/components/IconButton/IconButton';
import { SectionCard } from '@/components/SectionCard/SectionCard';
import { Button } from '@/components/ui/button';
import { archiveCoffee } from '@/lib/bagActions';
import { compareBags } from '@/lib/bagFacts';
import { openCellarSheet } from '@/lib/cellarSheets';
import { CAFFEINE_CLASS_NAMES, PROCESS_NAMES, peakDays, ROAST_LEVEL_NAMES } from '@/lib/cellarText';
import { useCellar, useToday } from '@/lib/useCellar';
import { useCupCosts } from '@/lib/useCupCosts';
import { useOpenRow } from '@/lib/useOpenRow';

const percent = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 2 });

function caffeineText({ caffeineClass, customCaffeineFraction }: Coffee) {
  return caffeineClass === 'custom' && customCaffeineFraction !== null
    ? `${percent.format(customCaffeineFraction)} of the beans`
    : CAFFEINE_CLASS_NAMES[caffeineClass];
}

/** An open coffee (docs/spec.md, "Beans"): its bags, and all that is known of it. */
export default function CoffeeView({ id }: DetailViewProps) {
  const { coffees, bags, zone, isRowAwaited } = useCellar();
  const today = useToday();
  const cupCosts = useCupCosts();
  const coffee = useOpenRow(
    id,
    coffees.find((each) => each.id === id),
  );
  const own = useMemo(
    () => bags.filter(({ bag }) => bag.coffeeId === id).sort(compareBags),
    [bags, id],
  );
  if (!coffee) return isRowAwaited ? null : <MissingDetail kind="coffee" />;
  const { start, end, own: ownPeak } = peakDays(coffee);
  const archived = coffee.archivedAt !== null;
  return (
    <DetailView
      title={coffee.name}
      subtitle={coffee.roaster}
      actions={
        <IconButton label="Edit coffee" onClick={() => openCellarSheet({ kind: 'editCoffee', id })}>
          <Pencil />
        </IconButton>
      }
    >
      <TastingNotes coffee={coffee} />
      {archived ? (
        <div className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
          <p className="text-sm">
            Archived: it is hidden from the Cellar and from new bags. Its bags stay in use.
          </p>
          <Button className="h-12 rounded-xl" onClick={() => archiveCoffee(id, false)}>
            <ArchiveRestore aria-hidden />
            Bring it back
          </Button>
        </div>
      ) : (
        <Button
          className="h-12 rounded-xl"
          onClick={() => openCellarSheet({ kind: 'newBag', coffeeId: id })}
        >
          <Plus aria-hidden />
          New bag
        </Button>
      )}
      {own.length > 0 && (
        <SectionCard title="Bags" flush>
          {own.map((facts) => (
            <BagRow
              key={facts.bag.id}
              facts={facts}
              zone={zone}
              today={today}
              cupCost={cupCosts.get(facts.bag.id)}
            />
          ))}
        </SectionCard>
      )}
      <DriftLink coffeeId={id} />
      <DetailRows
        title="Details"
        rows={[
          ['Origins', coffee.origins.join(', ')],
          ['Varietals', coffee.varietals.join(', ')],
          [
            'Process',
            [coffee.process && PROCESS_NAMES[coffee.process], coffee.processNote]
              .filter(Boolean)
              .join(' · '),
          ],
          ['Roast level', coffee.roastLevel && ROAST_LEVEL_NAMES[coffee.roastLevel]],
          ['Peak', `${start} to ${end} days${ownPeak ? '' : ', by its roast'}`],
          ['Caffeine', caffeineText(coffee)],
        ]}
      />
      <NotesCard>{coffee.notes}</NotesCard>
      <div className="flex flex-wrap justify-center gap-2">
        {!archived && (
          <Button
            variant="ghost"
            className="text-muted-foreground"
            onClick={() => archiveCoffee(id, true)}
          >
            <Archive aria-hidden />
            Archive coffee
          </Button>
        )}
        {own.length === 0 && (
          <Button
            variant="ghost"
            className="text-muted-foreground"
            onClick={() => openCellarSheet({ kind: 'deleteCoffee', id })}
          >
            <Trash2 aria-hidden />
            Delete coffee
          </Button>
        )}
      </div>
    </DetailView>
  );
}
