import { Search, SlidersHorizontal, X } from 'lucide-react';
import { type ReactNode, type Ref, useRef } from 'react';
import { IconButton } from '@/components/IconButton/IconButton';
import { haptics } from '@/lib/haptics';
import { OWN_ESCAPE } from '@/lib/ownEscape';
import { cn } from '@/lib/utils';

/** A search that narrows what is below it as it is typed. Escape empties it before anything else. */
export function SearchField({
  label,
  value,
  onChange,
  inputRef,
  className,
}: {
  /** Such as "Search coffees". */
  label: string;
  value: string;
  onChange: (value: string) => void;
  inputRef?: Ref<HTMLInputElement>;
  className?: string;
}) {
  const own = useRef<HTMLInputElement | null>(null);
  return (
    <div
      className={cn(
        'flex h-11 min-w-0 items-center gap-2 rounded-2xl border bg-card pl-3.5 focus-within:ring-[3px] focus-within:ring-ring/60',
        className,
      )}
    >
      <Search className="size-5 shrink-0 text-muted-foreground" aria-hidden />
      <input
        ref={(element) => {
          own.current = element;
          if (typeof inputRef === 'function') inputRef(element);
          else if (inputRef) inputRef.current = element;
        }}
        type="search"
        aria-label={label}
        placeholder="Search"
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="search"
        {...(value && { [OWN_ESCAPE]: '' })}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && value) {
            event.preventDefault();
            onChange('');
          } else if (event.key === 'Enter') {
            // It has searched already, and must not send a form it is in.
            event.preventDefault();
            event.currentTarget.blur();
          }
        }}
        className="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <IconButton
          label="Clear search"
          className="text-muted-foreground"
          onClick={() => {
            onChange('');
            own.current?.focus({ preventScroll: true });
          }}
        >
          <X />
        </IconButton>
      )}
    </div>
  );
}

/** Opens the filters of a list, with how many are on. */
export function FilterButton({ filters, onPress }: { filters: number; onPress: () => void }) {
  return (
    <IconButton
      label={filters > 0 ? `Filter, ${filters} on` : 'Filter'}
      aria-haspopup="dialog"
      onClick={() => {
        haptics.toggle();
        onPress();
      }}
      className={cn(
        'relative rounded-2xl border bg-card [&_svg]:size-5',
        filters > 0 && 'text-brand',
      )}
    >
      <SlidersHorizontal />
      {filters > 0 && (
        <span
          aria-hidden
          className="absolute top-1.5 right-1.5 flex min-h-4 min-w-4 items-center justify-center rounded-full bg-brand px-1 font-semibold text-[0.625rem] text-brand-foreground tabular-nums leading-none"
        >
          {filters}
        </span>
      )}
    </IconButton>
  );
}

/**
 * The row over a list that can be searched and filtered: the search, the button that opens the
 * filters with how many are on, and what adds to the list.
 */
export function SearchBar({
  filters,
  onFilters,
  children,
  ...search
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  inputRef?: Ref<HTMLInputElement>;
  /** How many filters are on. */
  filters: number;
  onFilters: () => void;
  children?: ReactNode;
}) {
  return (
    <div className="flex gap-2">
      <SearchField {...search} className="flex-1" />
      <FilterButton filters={filters} onPress={onFilters} />
      {children}
    </div>
  );
}

/** Under the bar while something narrows the list: what does, how much is left, and the way out. */
export function Narrowed({
  shown,
  by,
  onClear,
}: {
  /** Such as "4 of 12 coffees". */
  shown: string;
  /** The filters in words. */
  by: readonly string[];
  onClear: () => void;
}) {
  return (
    <div className="-my-2 flex min-h-11 items-center gap-2 px-1">
      <p className="min-w-0 flex-1 text-muted-foreground text-sm tabular-nums" aria-live="polite">
        {[shown, ...by].join(' · ')}
      </p>
      <button
        type="button"
        onClick={() => {
          haptics.selection();
          onClear();
        }}
        className="-mr-2 min-h-11 shrink-0 rounded-xl px-2 font-medium text-brand text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/60"
      >
        Clear
      </button>
    </div>
  );
}
