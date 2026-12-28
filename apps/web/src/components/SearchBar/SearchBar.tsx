import { Search, SlidersHorizontal, X } from 'lucide-react';
import { type MouseEvent, type ReactNode, type Ref, type RefObject, useRef } from 'react';
import { IconButton } from '@/components/IconButton/IconButton';
import { haptics } from '@/lib/haptics';
import { OWN_ESCAPE } from '@/lib/ownEscape';
import { cn } from '@/lib/utils';

/** What floats above the dock is as high as the siblings' search, and on a short page a little less. */
const FLOATING = 'glass h-[var(--search-height)] rounded-[1.125rem]';

/** A search that narrows what is below it as it is typed. Escape empties it before anything else. */
export function SearchField({
  label,
  value,
  onChange,
  inputRef,
  focusKey,
  floating = false,
  className,
}: {
  /** Such as "Search coffees". */
  label: string;
  value: string;
  onChange: (value: string) => void;
  inputRef?: Ref<HTMLInputElement>;
  /** Finds it again where a fold draws it anew (`data-focus-key`). */
  focusKey?: string;
  /** On glass over the page (`BottomSearchBar`). */
  floating?: boolean;
  className?: string;
}) {
  const own = useRef<HTMLInputElement | null>(null);
  return (
    <div
      className={cn(
        'flex min-w-0 items-center gap-2 pl-3.5 focus-within:ring-[3px] focus-within:ring-ring/60',
        floating ? FLOATING : 'h-11 rounded-2xl border bg-card',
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
        data-focus-key={focusKey}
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
export function FilterButton({
  filters,
  onPress,
  buttonRef,
  floating = false,
}: {
  filters: number;
  onPress: () => void;
  buttonRef?: Ref<HTMLButtonElement>;
  /** On glass over the page (`BottomSearchBar`). */
  floating?: boolean;
}) {
  return (
    <IconButton
      ref={buttonRef}
      data-focus-key="list-filter"
      label={filters > 0 ? `Filter, ${filters} on` : 'Filter'}
      aria-haspopup="dialog"
      onClick={() => {
        haptics.toggle();
        onPress();
      }}
      className={cn(
        'relative [&_svg]:size-5',
        floating ? cn(FLOATING, 'aspect-square w-auto') : 'rounded-2xl border bg-card',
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

export type SearchProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  inputRef?: Ref<HTMLInputElement>;
  focusKey?: string;
  /** How many filters are on. */
  filters: number;
  onFilters: () => void;
  filterRef?: Ref<HTMLButtonElement>;
};

/**
 * The row over a list that can be searched and filtered: the search, the button that opens the
 * filters with how many are on, and what adds to the list.
 */
export function SearchBar({
  filters,
  onFilters,
  filterRef,
  children,
  ...search
}: SearchProps & { children?: ReactNode }) {
  return (
    <div className="flex gap-2">
      <SearchField {...search} className="flex-1" />
      <FilterButton filters={filters} onPress={onFilters} buttonRef={filterRef} />
      {children}
    </div>
  );
}

/** One filter that is on, and what takes it off. */
export type ActiveFilter = { key: string; label: string; remove: () => void };

/** A press leaves the focus where it is, so a search that is being typed keeps its keyboard. */
const keepFocus = { onMouseDown: (event: MouseEvent) => event.preventDefault() };

/** Hands the focus on before what has it goes away. */
function handOver(from: Element, to: HTMLElement | null | undefined) {
  if (document.activeElement === from) to?.focus();
}

/**
 * How much of a list is shown, with Clear while something narrows it, and under it a chip for each
 * filter that is on. By touch the chips stay on one line that scrolls sideways, so that any number
 * of them leaves the list its place; a mouse cannot swipe, so there they wrap.
 */
export function Narrowed({
  shown,
  filters,
  onClear,
  clearedTo,
  children,
}: {
  /** Such as "4 coffees". */
  shown: string;
  filters: readonly ActiveFilter[];
  /** Takes everything off. Left out while nothing narrows the list. */
  onClear?: () => void;
  /** What has the focus once the last chip or Clear is gone: the button that opens the filters. */
  clearedTo: RefObject<HTMLElement | null>;
  /** What stands at the end of the line. */
  children?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col">
      <div className="flex min-h-11 items-center gap-2 pl-1">
        <p className="min-w-0 flex-1 text-muted-foreground text-sm tabular-nums" aria-live="polite">
          {shown}
        </p>
        {onClear && (
          <button
            type="button"
            {...keepFocus}
            onClick={({ currentTarget }) => {
              haptics.selection();
              handOver(currentTarget, clearedTo.current);
              onClear();
            }}
            className="min-h-11 shrink-0 rounded-xl px-3 font-medium text-brand text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/60"
          >
            Clear
          </button>
        )}
        {children}
      </div>
      {filters.length > 0 && (
        <ul
          aria-label="Filters on"
          className="relative flex gap-1.5 overflow-x-auto overscroll-x-contain px-1 [scrollbar-width:none] pointer-fine:flex-wrap pointer-fine:gap-y-0"
        >
          {filters.map(({ key, label, remove }) => (
            <li key={key} className="flex max-w-full shrink-0">
              <button
                type="button"
                aria-label={`Remove ${label} filter`}
                {...keepFocus}
                onClick={({ currentTarget }) => {
                  haptics.selection();
                  const chip = currentTarget.parentElement;
                  const next = chip?.nextElementSibling ?? chip?.previousElementSibling;
                  handOver(currentTarget, next?.querySelector('button') ?? clearedTo.current);
                  remove();
                }}
                // The chip is drawn smaller than what can be pressed.
                className="group flex min-h-11 min-w-11 max-w-full items-center outline-none"
              >
                <span className="flex min-h-8 min-w-0 items-center gap-1.5 rounded-lg bg-foreground/[0.06] py-1 pr-2 pl-3 text-sm transition-colors group-hover:bg-foreground/[0.1] group-focus-visible:ring-[3px] group-focus-visible:ring-ring/60">
                  <span className="truncate">{label}</span>
                  <X className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
