import type { BrewLog } from '@dial/shared';
import { localDate } from '@dial/shared/engine/days';
import { BrewRow } from '@/components/BrewRow/BrewRow';
import { SectionCard } from '@/components/SectionCard/SectionCard';
import { useBags } from '@/lib/bags';
import { plural } from '@/lib/cellarText';
import { haptics } from '@/lib/haptics';
import { dayText } from '@/lib/historyText';
import type { HistoryFilters } from '@/lib/historyView';
import { useShowHistory } from '@/lib/showHistory';
import { useBarZone, useToday } from '@/lib/useCellar';

/** The brews listed before the rest is left to the History tab. */
const LATEST = 3;

type LatestBrewsProps = {
  /** All of them, newest first. */
  brews: readonly BrewLog[];
  /** What narrows the History tab to the same brews. */
  filters: Partial<HistoryFilters>;
  /** They are of one bag, which needs no name on every row. */
  ofBag?: boolean;
};

/** What was last brewed from a bag or with some gear, and the way to all of it. Nothing without brews. */
export function LatestBrews(props: LatestBrewsProps) {
  return props.brews.length === 0 ? null : <Latest {...props} />;
}

function Latest({ brews, filters, ofBag }: LatestBrewsProps) {
  const { bags } = useBags();
  const zone = useBarZone();
  const today = useToday();
  const showHistory = useShowHistory();
  return (
    <SectionCard title="Brews" flush>
      {brews.slice(0, LATEST).map((brew) => (
        <BrewRow
          key={brew.id}
          ofBag={ofBag}
          brew={brew}
          when={dayText(localDate(brew.brewedAt, zone), today)}
          currency={bags.find(({ id }) => id === brew.bagId)?.currency}
        />
      ))}
      <button
        type="button"
        onClick={() => {
          haptics.selection();
          showHistory(filters);
        }}
        className="min-h-12 w-full px-4 text-left font-medium text-brand text-sm outline-none transition-colors hover:bg-foreground/[0.03] focus-visible:ring-[3px] focus-visible:ring-ring/60 focus-visible:ring-inset"
      >
        {brews.length === 1 ? 'Open in History' : `All ${plural(brews.length, 'brew')} in History`}
      </button>
    </SectionCard>
  );
}
