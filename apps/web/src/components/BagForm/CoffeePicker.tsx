import type { Coffee } from '@dial/shared';
import { ChevronRight, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { SearchField } from '@/components/SearchBar/SearchBar';
import { coffeeLine } from '@/lib/cellarText';
import { haptics } from '@/lib/haptics';
import { matchesSearch } from '@/lib/searchText';

/** A list this short is read faster than it is searched. */
const SEARCH_FROM = 7;

/** The first step of a new bag: which coffee it is, the ones bought last on top, or a new one. */
export function CoffeePicker({
  coffees,
  onPick,
  onNew,
}: {
  /** In the order to offer them. */
  coffees: readonly Coffee[];
  onPick: (coffee: Coffee) => void;
  /** With what was searched for, which is likely its name. */
  onNew: (name: string) => void;
}) {
  const [search, setSearch] = useState('');
  const shown = useMemo(
    () => coffees.filter(({ name, roaster }) => matchesSearch(search, [name, roaster])),
    [coffees, search],
  );
  const typed = search.trim();
  const row =
    'flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left outline-none transition-colors hover:bg-foreground/[0.03] focus-visible:ring-[3px] focus-visible:ring-ring/60 focus-visible:ring-inset';
  return (
    <div className="flex flex-col gap-3 pb-1">
      {coffees.length >= SEARCH_FROM && (
        <SearchField label="Search coffees" value={search} onChange={setSearch} />
      )}
      <ul className="divide-y overflow-hidden rounded-2xl border bg-card" aria-label="Coffees">
        <li>
          <button
            type="button"
            onClick={() => {
              haptics.selection();
              onNew(typed);
            }}
            className={row}
          >
            <Plus className="size-5 shrink-0 text-brand" aria-hidden />
            <span className="wrap-anywhere min-w-0 flex-1 font-medium text-brand">
              {typed ? `New coffee “${typed}”` : 'New coffee'}
            </span>
          </button>
        </li>
        {shown.map((coffee) => {
          const line = coffeeLine(coffee);
          return (
            <li key={coffee.id}>
              <button
                type="button"
                onClick={() => {
                  haptics.selection();
                  onPick(coffee);
                }}
                className={row}
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="wrap-anywhere font-medium">{coffee.name}</span>
                  {line && <span className="text-muted-foreground text-sm">{line}</span>}
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
