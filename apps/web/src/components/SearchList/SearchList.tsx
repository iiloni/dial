import { Check, Search } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { haptics } from '@/lib/haptics';
import { cn } from '@/lib/utils';

export type SearchOption = {
  value: string;
  label: string;
  /** Beside the label, such as a zone's offset. The search finds it too. */
  detail: string;
};

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[\s_/]+/g, ' ');

/**
 * One of many choices, for a sheet: a list narrowed by a search, opened on the chosen one.
 * Bounce's time zone picker, for any list.
 */
export function SearchList({
  noun,
  none = 'Nothing matches.',
  options,
  value,
  onChange,
}: {
  /** What is chosen, in the plural, such as "time zones". */
  noun: string;
  /** What to say when a search finds nothing. */
  none?: string;
  options: readonly SearchOption[];
  value: string;
  onChange: (value: string) => void;
}) {
  const [query, setQuery] = useState('');
  const list = useRef<HTMLUListElement>(null);
  const wanted = plain(query).trim();
  const shown = wanted
    ? options.filter(({ label, detail }) => plain(`${label} ${detail}`).includes(wanted))
    : options;

  // Opens with the chosen one in the middle of the list rather than at its far end. Moving the
  // list itself keeps the panel behind it from scrolling, as scrollIntoView would.
  useLayoutEffect(() => {
    const box = list.current;
    const chosen = box?.querySelector<HTMLElement>('[aria-pressed="true"]');
    // The list is `relative`, so `offsetTop` counts from its own top.
    if (box && chosen)
      box.scrollTop = chosen.offsetTop - (box.clientHeight - chosen.offsetHeight) / 2;
  }, []);

  const choose = (option: SearchOption) => {
    haptics.selection();
    onChange(option.value);
  };

  return (
    <div className="flex flex-col gap-2">
      <label className="flex h-11 items-center gap-2 rounded-xl bg-foreground/[0.06] px-3 focus-within:ring-2 focus-within:ring-ring/70 focus-within:ring-inset">
        <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <input
          type="search"
          aria-label={`Search ${noun}`}
          placeholder="Search"
          autoComplete="off"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            if (list.current) list.current.scrollTop = 0;
          }}
          onKeyDown={(event) => {
            const first = shown[0];
            if (event.key !== 'Enter' || !wanted || !first) return;
            event.preventDefault();
            choose(first);
          }}
          className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
        />
      </label>
      {/* As tall as its sheet has room for, so that only the list scrolls. */}
      <ul
        ref={list}
        className="relative h-[clamp(6rem,calc(var(--sheet-room,100dvh)-10rem),20rem)] overflow-y-auto overscroll-contain"
      >
        {shown.map((option) => {
          const selected = option.value === value;
          return (
            <li key={option.value}>
              <button
                type="button"
                data-value={option.value}
                aria-pressed={selected}
                onClick={() => choose(option)}
                className={cn(
                  'flex min-h-11 w-full items-center gap-2 rounded-xl px-3 py-1.5 text-left text-sm outline-none transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-ring/70 focus-visible:ring-inset',
                  selected ? 'bg-foreground/[0.08] font-medium' : 'hover:bg-foreground/[0.06]',
                )}
              >
                <span className="wrap-anywhere min-w-0 flex-1">{option.label}</span>
                <span className="shrink-0 text-muted-foreground text-xs tabular-nums">
                  {option.detail}
                </span>
                {selected && <Check className="size-4 shrink-0" aria-hidden />}
              </button>
            </li>
          );
        })}
        {shown.length === 0 && (
          <li className="px-3 py-6 text-center text-muted-foreground text-sm">{none}</li>
        )}
      </ul>
    </div>
  );
}
