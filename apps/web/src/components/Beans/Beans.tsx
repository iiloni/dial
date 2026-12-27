import { roastLevelSchema } from '@dial/shared';
import { Bean, Plus, SearchX } from 'lucide-react';
import { memo, useDeferredValue, useMemo, useRef, useState } from 'react';
import { ChoicePills, toggled } from '@/components/ChoicePills/ChoicePills';
import { EmptyState } from '@/components/EmptyState/EmptyState';
import { FilterSheet } from '@/components/FilterSheet/FilterSheet';
import { BottomSearchBar } from '@/components/SearchBar/BottomSearchBar';
import {
  type ActiveFilter,
  Narrowed,
  SearchBar,
  type SearchProps,
} from '@/components/SearchBar/SearchBar';
import { SlidingList } from '@/components/SlidingList/SlidingList';
import { Button } from '@/components/ui/button';
import { getSignedInUser } from '@/lib/auth';
import { STATUS_ORDER } from '@/lib/bagFacts';
import { cellarFiltersKey } from '@/lib/cellarFilters';
import { useAskedSearch } from '@/lib/cellarSearch';
import { openCellarSheet } from '@/lib/cellarSheets';
import { plural, ROAST_LEVEL_NAMES, STATUS_NAMES } from '@/lib/cellarText';
import {
  type CellarFilters,
  type CoffeeGroup,
  cellarFiltersSchema,
  cellarGroups,
  filterCount,
  NO_FILTERS,
  type Roaster,
  roastersOf,
} from '@/lib/cellarView';
import { isKeyboardUp } from '@/lib/keyboard';
import { useLayoutMode } from '@/lib/layout';
import { usePersistentState } from '@/lib/storage';
import { useCellar, useToday } from '@/lib/useCellar';
import { useCupCosts } from '@/lib/useCupCosts';
import { CoffeeCard } from './CoffeeCard';

const newBag = () => openCellarSheet({ kind: 'newBag' });

/** The Cellar's bags under their coffees (docs/spec.md, "Beans"). */
export function Beans() {
  const { coffees, bags, zone, isAwaited } = useCellar();
  const today = useToday();
  const cupCosts = useCupCosts();
  const [filters, storeFilters] = usePersistentState(
    cellarFiltersKey(getSignedInUser()?.id ?? ''),
    cellarFiltersSchema,
    NO_FILTERS,
  );
  const [search, storeSearch] = useState('');
  const [filtering, setFiltering] = useState(false);
  const { side } = useLayoutMode();
  const list = useRef<HTMLDivElement>(null);
  // Both are in reach from anywhere in the list, and what they find begins at its top. Over a keyboard
  // there is no room for what stands above the list.
  const toTop = () => {
    if (isKeyboardUp()) list.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
    else window.scrollTo({ top: 0, behavior: 'instant' });
  };
  const setFilters = (next: CellarFilters) => {
    storeFilters(next);
    toTop();
  };
  const setSearch = (next: string) => {
    storeSearch(next);
    toTop();
  };
  // Typing stays ahead of a long list.
  const searched = useDeferredValue(search);
  const groups = useMemo(
    () => cellarGroups(coffees, bags, filters, searched),
    [coffees, bags, filters, searched],
  );
  const field = useRef<HTMLInputElement>(null);
  useAskedSearch(field);
  const filterButton = useRef<HTMLButtonElement>(null);

  if (isAwaited) return null;
  if (coffees.length === 0)
    return (
      <EmptyState
        icon={Bean}
        title="No coffee yet"
        action={
          <Button className="rounded-xl px-5" onClick={newBag}>
            <Plus aria-hidden />
            New bag
          </Button>
        }
      >
        Add the bag you're drinking now.
      </EmptyState>
    );

  const roasters = roastersOf(coffees);
  const archived = coffees.filter(({ archivedAt }) => archivedAt !== null).length;
  const count = filterCount(filters);
  const isNarrowed = count > 0 || searched.trim() !== '';
  const clear = () => {
    setSearch('');
    setFilters(NO_FILTERS);
  };
  const bar: SearchProps = {
    label: 'Search coffees',
    value: search,
    onChange: setSearch,
    inputRef: field,
    focusKey: 'cellar-search',
    filters: count,
    onFilters: () => setFiltering(true),
    filterRef: filterButton,
  };
  const narrowed = {
    shown: plural(groups.length, 'coffee'),
    filters: activeFilters(filters, roasters, setFilters),
    onClear: isNarrowed ? clear : undefined,
    clearedTo: filterButton,
  };
  const addBag = (
    <Button
      className="rounded-2xl px-4 @max-[13.3rlh]:w-11 @max-[13.3rlh]:px-0"
      aria-label="New bag"
      data-focus-key="new-bag"
      onClick={newBag}
    >
      <Plus className="size-5" aria-hidden />
      <span className="@max-[13.3rlh]:hidden">New bag</span>
    </Button>
  );
  return (
    <div ref={list} className="@container flex scroll-mt-6 short:scroll-mt-2 flex-col gap-4 pb-2">
      {side ? (
        <>
          <SearchBar {...bar}>{addBag}</SearchBar>
          {isNarrowed && (
            <div className="-my-2">
              <Narrowed {...narrowed} />
            </div>
          )}
        </>
      ) : (
        <>
          <Narrowed {...narrowed}>{addBag}</Narrowed>
          <BottomSearchBar {...bar} />
        </>
      )}
      {groups.length === 0 ? (
        isNarrowed ? (
          <EmptyState
            icon={SearchX}
            title="No coffee matches"
            action={
              <Button variant="secondary" className="rounded-xl px-5" onClick={clear}>
                {count > 0 ? 'Clear filters' : 'Clear search'}
              </Button>
            }
          />
        ) : (
          <EmptyState icon={Bean} title="Every coffee is archived">
            They show with the Archived filter.
          </EmptyState>
        )
      ) : (
        <CoffeeList
          groups={groups}
          zone={zone}
          today={today}
          cupCosts={cupCosts}
          showFinished={filters.statuses.includes('finished')}
        />
      )}
      <FilterSheet
        open={filtering}
        onOpenChange={setFiltering}
        onClear={count > 0 ? () => setFilters(NO_FILTERS) : undefined}
        showing={`Show ${plural(groups.length, 'coffee')}`}
      >
        <ChoicePills
          legend="Bags"
          options={STATUS_ORDER.map((value) => ({ value, label: STATUS_NAMES[value] }))}
          chosen={filters.statuses}
          onToggle={(status) =>
            setFilters({ ...filters, statuses: toggled(filters.statuses, status) })
          }
        />
        <ChoicePills
          legend="Roast level"
          options={roastLevelSchema.options.map((value) => ({
            value,
            label: ROAST_LEVEL_NAMES[value],
          }))}
          chosen={filters.roastLevels}
          onToggle={(level) =>
            setFilters({ ...filters, roastLevels: toggled(filters.roastLevels, level) })
          }
        />
        {roasters.length > 0 && (
          <ChoicePills
            legend="Roaster"
            options={roasters.map(({ key, name }) => ({ value: key, label: name }))}
            chosen={filters.roasters}
            onToggle={(roaster) =>
              setFilters({ ...filters, roasters: toggled(filters.roasters, roaster) })
            }
          />
        )}
        {(archived > 0 || filters.archived) && (
          <ChoicePills
            legend="Archive"
            options={[{ value: 'archived', label: `Archived coffees (${archived})` }]}
            chosen={filters.archived ? ['archived'] : []}
            onToggle={() => setFilters({ ...filters, archived: !filters.archived })}
          />
        )}
      </FilterSheet>
    </div>
  );
}

/** A chip for each filter that is on. */
function activeFilters(
  filters: CellarFilters,
  roasters: readonly Roaster[],
  onChange: (filters: CellarFilters) => void,
): ActiveFilter[] {
  const { statuses, roastLevels, archived } = filters;
  return [
    ...statuses.map((status) => ({
      key: `status:${status}`,
      label: STATUS_NAMES[status],
      remove: () => onChange({ ...filters, statuses: toggled(statuses, status) }),
    })),
    ...roastLevels.map((level) => ({
      key: `roast:${level}`,
      label: `${ROAST_LEVEL_NAMES[level]} roast`,
      remove: () => onChange({ ...filters, roastLevels: toggled(roastLevels, level) }),
    })),
    ...filters.roasters.map((key) => ({
      key: `roaster:${key}`,
      // One whose last coffee is gone has only its key left.
      label: roasters.find((each) => each.key === key)?.name ?? key,
      remove: () => onChange({ ...filters, roasters: toggled(filters.roasters, key) }),
    })),
    ...(archived
      ? [
          {
            key: 'archived',
            label: 'Archived',
            remove: () => onChange({ ...filters, archived: false }),
          },
        ]
      : []),
  ];
}

/** Drawn again only when the list itself changes, not with every letter of a search. */
const CoffeeList = memo(function CoffeeList({
  groups,
  zone,
  today,
  cupCosts,
  showFinished,
}: {
  groups: readonly CoffeeGroup[];
  zone: string;
  today: string;
  cupCosts: ReadonlyMap<string, string>;
  showFinished: boolean;
}) {
  return (
    <SlidingList of={groups}>
      <ul className="flex flex-col gap-3" aria-label="Coffees">
        {groups.map((group) => (
          <li key={group.coffee.id} data-slide={group.coffee.id}>
            <CoffeeCard
              group={group}
              zone={zone}
              today={today}
              cupCosts={cupCosts}
              showFinished={showFinished}
            />
          </li>
        ))}
      </ul>
    </SlidingList>
  );
});
