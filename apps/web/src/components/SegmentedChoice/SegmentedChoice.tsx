import type { LucideIcon } from 'lucide-react';
import { motion } from 'motion/react';
import { useRef } from 'react';
import { haptics } from '@/lib/haptics';
import { useSlidingMark } from '@/lib/slidingMark';
import { cn } from '@/lib/utils';

export type SegmentedOption<T> = {
  value: T;
  label: string;
  icon?: LucideIcon;
  disabled?: boolean;
};

/**
 * One of two to four choices, all of them in view, such as Hot or Iced: Throw's, with a sliding
 * mark under the chosen one. `value` is null while nothing is chosen. `flush` leaves out the
 * track, for a row that a card already holds, as Settings' do.
 */
export function SegmentedChoice<T extends string | number>({
  legend,
  options,
  value,
  onChange,
  flush = false,
  className,
}: {
  /** Names the choice for assistive technology. Show it beside the row too where it is needed. */
  legend: string;
  options: readonly SegmentedOption<T>[];
  value: T | null;
  onChange: (value: T) => void;
  flush?: boolean;
  className?: string;
}) {
  const row = useRef<HTMLFieldSetElement>(null);
  const index = options.findIndex((option) => option.value === value);
  const mark = useSlidingMark(row, index, options.length);
  return (
    <fieldset
      ref={row}
      className={cn(
        'relative grid min-w-0 auto-cols-fr grid-flow-col gap-1',
        flush ? 'p-1.5' : 'rounded-2xl bg-foreground/[0.06] p-1',
        className,
      )}
    >
      <legend className="sr-only">{legend}</legend>
      {index >= 0 && (
        <motion.span
          aria-hidden
          className={cn(
            'segment-chosen absolute left-0 rounded-xl',
            flush ? 'inset-y-1.5' : 'inset-y-1',
          )}
          style={mark}
        />
      )}
      {options.map(({ value: option, label, icon: Icon, disabled }) => {
        const selected = value === option;
        return (
          <button
            key={option}
            type="button"
            data-segment=""
            aria-pressed={selected}
            disabled={disabled}
            onClick={() => {
              if (selected) return;
              haptics.selection();
              onChange(option);
            }}
            className={cn(
              'relative flex min-h-11 min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1.5 py-2 text-center font-medium text-sm leading-tight outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/60 disabled:pointer-events-none disabled:opacity-50',
              selected ? 'text-foreground' : 'text-foreground/70 hover:text-foreground',
            )}
          >
            {Icon && <Icon className="size-5" aria-hidden />}
            {label}
          </button>
        );
      })}
    </fieldset>
  );
}
