import type { BrewLog } from '@dial/shared';
import { NotebookPen, SearchX } from 'lucide-react';
import { useDeferredValue, useMemo, useState } from 'react';
import { EmptyState } from '@/components/EmptyState/EmptyState';
import { FilterButton, Narrowed } from '@/components/SearchBar/SearchBar';
import { Button } from '@/components/ui/button';
import { getSignedInUser } from '@/lib/auth';
import { useBrewers } from '@/lib/brewers';
import { newestFirst, useAllBrews } from '@/lib/brews';
import { plural } from '@/lib/cellarText';
import { useGrinders } from '@/lib/grinders';
import { historyFiltersKey } from '@/lib/historyFilters';
import {
  brewDays,
  filterBrews,
  historyFilterCount,
  historyFiltersSchema,
  historyOptions,
  NO_HISTORY_FILTERS,
} from '@/lib/historyView';
import { useStartBrew } from '@/lib/startBrew';
import { usePersistentState } from '@/lib/storage';
import { useAwaitingSync } from '@/lib/syncStatus';
import { useCellar, useToday } from '@/lib/useCellar';
import { filterWords, HistoryFilterSheet } from './HistoryFilterSheet';
import { HistoryList } from './HistoryList';

/** Every brew as it was logged, newest first (docs/spec.md, "History"). */
export function History() {
  const { brews: rows, isLoading } = useAllBrews();
  const { coffees, bags: cellar, zone } = useCellar();
  const { brewers } = useBrewers();
  const { grinders } = useGrinders();
  const today = useToday();
  const [filters, setFilters] = usePersistentState(
    historyFiltersKey(getSignedInUser()?.id ?? ''),
    historyFiltersSchema,
    NO_HISTORY_FILTERS,
  );
  const [filtering, setFiltering] = useState(false);
  const brews = useMemo(
    () => newestFirst(rows.filter(({ deletedAt }) => deletedAt === null)),
    [rows],
  );
  const isAwaited = useAwaitingSync(isLoading, rows.length);
  // A choice shows as pressed at once, and the list behind the sheet follows.
  const applied = useDeferredValue(filters);
  const shown = useMemo(() => filterBrews(brews, applied), [brews, applied]);
  const days = useMemo(() => brewDays(shown, zone), [shown, zone]);
  const bags = useMemo(() => cellar.map(({ bag }) => bag), [cellar]);
  const currencies = useCurrencies(bags);
  const options = useMemo(
    () => historyOptions(brews, { coffees, bags, brewers, grinders }, filters, today),
    [brews, coffees, bags, brewers, grinders, filters, today],
  );

  if (isAwaited) return null;
  if (brews.length === 0)
    return <NoBrews canBrew={bags.some(({ status }) => status !== 'finished')} />;

  const count = historyFilterCount(filters);
  const clear = () => setFilters(NO_HISTORY_FILTERS);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          {count > 0 ? (
            <Narrowed shown={brewCount(shown)} by={filterWords(filters, options)} onClear={clear} />
          ) : (
            <p className="px-1 text-muted-foreground text-sm tabular-nums">{brewCount(brews)}</p>
          )}
        </div>
        <FilterButton filters={count} onPress={() => setFiltering(true)} />
      </div>
      {shown.length === 0 ? (
        <EmptyState
          icon={SearchX}
          title="No brews match"
          action={
            <Button variant="secondary" className="h-12 rounded-xl px-5" onClick={clear}>
              Clear filters
            </Button>
          }
        />
      ) : (
        <HistoryList days={days} zone={zone} today={today} currencies={currencies} />
      )}
      <HistoryFilterSheet
        open={filtering}
        onOpenChange={setFiltering}
        filters={filters}
        onChange={setFilters}
        options={options}
        showing={`Show ${brewCount(shown)}`}
      />
    </div>
  );
}

const brewCount = (brews: readonly BrewLog[]) => plural(brews.length, 'brew');

/** The same map for as long as it says the same: ages move every minute, and the list is long. */
function useCurrencies(bags: readonly { id: string; currency: string }[]) {
  const key = bags.map(({ id, currency }) => `${id} ${currency}`).join();
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` says when they differ.
  return useMemo(() => new Map(bags.map(({ id, currency }) => [id, currency])), [key]);
}

function NoBrews({ canBrew }: { canBrew: boolean }) {
  const startBrew = useStartBrew();
  return (
    <EmptyState
      icon={NotebookPen}
      title="No brews yet"
      action={
        canBrew && (
          <Button className="h-12 rounded-xl px-5" onClick={startBrew}>
            Brew
          </Button>
        )
      }
    />
  );
}
