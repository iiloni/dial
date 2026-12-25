import { AnimatePresence, motion } from 'motion/react';
import { type KeyboardEvent, type ReactNode, useId, useRef } from 'react';
import { haptics } from '@/lib/haptics';
import { useSlidingMark } from '@/lib/slidingMark';
import { cn } from '@/lib/utils';

export type PageTab<T extends string> = { value: T; label: string; panel: ReactNode };

/**
 * The tabs inside a main page, over the panel of the open one: Beans and Gear in the Cellar.
 * `usePageView` keeps which is open in the address. Leave out a tab the mode hides.
 */
export function PageTabs<T extends string>({
  label,
  tabs,
  value,
  onChange,
}: {
  /** Names the row of tabs, as its page. */
  label: string;
  tabs: readonly PageTab<T>[];
  value: T;
  onChange: (value: T) => void;
}) {
  const id = useId();
  const row = useRef<HTMLDivElement>(null);
  const index = Math.max(
    0,
    tabs.findIndex((tab) => tab.value === value),
  );
  const mark = useSlidingMark(row, index, tabs.length);
  const open = tabs[index];
  if (!open) return null;

  function choose(tab: PageTab<T>) {
    if (tab.value === open?.value) return;
    haptics.selection();
    onChange(tab.value);
  }

  function onKeyDown(event: KeyboardEvent) {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    const next =
      event.key === 'Home'
        ? tabs[0]
        : event.key === 'End'
          ? tabs.at(-1)
          : step && tabs[(index + step + tabs.length) % tabs.length];
    if (!next) return;
    event.preventDefault();
    choose(next);
    document.getElementById(`${id}-${next.value}`)?.focus();
  }

  return (
    <div className="flex flex-col gap-5">
      <div
        ref={row}
        role="tablist"
        aria-label={label}
        onKeyDown={onKeyDown}
        className="relative mx-auto flex w-full max-w-md gap-1 rounded-2xl bg-foreground/[0.06] p-1"
      >
        <motion.span
          aria-hidden
          data-tab-indicator=""
          className="segment-chosen absolute inset-y-1 left-0 rounded-xl"
          style={mark}
        />
        {tabs.map((tab) => {
          const selected = tab === open;
          return (
            <button
              key={tab.value}
              id={`${id}-${tab.value}`}
              type="button"
              role="tab"
              data-segment=""
              aria-selected={selected}
              aria-controls={selected ? `${id}-panel` : undefined}
              tabIndex={selected ? 0 : -1}
              onClick={() => choose(tab)}
              className={cn(
                // Wide words keep their room at a large font size, where equal thirds would cut them.
                'relative min-h-11 min-w-0 flex-auto truncate rounded-xl px-1.5 font-medium text-sm outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/60',
                selected ? 'text-foreground' : 'text-foreground/70 hover:text-foreground',
              )}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.div
          key={open.value}
          id={`${id}-panel`}
          role="tabpanel"
          aria-labelledby={`${id}-${open.value}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.1 } }}
          transition={{ duration: 0.2 }}
        >
          {open.panel}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
