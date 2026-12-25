import { haptics } from '@/lib/haptics';
import { cn } from '@/lib/utils';

export type Choice<T extends string> = { value: T; label: string };

/**
 * Several choices as pills that wrap, each on or off: the values of a filter, or a roast level that
 * can also be left unknown. `onToggle` gets the one pressed, and whether others may stay on is the
 * caller's to say. For one of two to four that is always chosen, use `SegmentedChoice`.
 */
export function ChoicePills<T extends string>({
  legend,
  options,
  chosen,
  onToggle,
}: {
  legend: string;
  options: readonly Choice<T>[];
  chosen: readonly T[];
  onToggle: (value: T) => void;
}) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 font-medium text-sm">{legend}</legend>
      <div className="flex flex-wrap gap-1.5">
        {options.map(({ value, label }) => {
          const on = chosen.includes(value);
          return (
            <button
              key={value}
              type="button"
              aria-pressed={on}
              onClick={() => {
                haptics.selection();
                onToggle(value);
              }}
              className={cn(
                'wrap-anywhere min-h-11 min-w-11 rounded-xl border px-3.5 py-2 text-sm outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/60',
                on
                  ? 'border-brand bg-brand font-medium text-brand-foreground'
                  : 'border-transparent bg-foreground/[0.06] hover:bg-foreground/[0.1]',
              )}
            >
              {label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

/** What is on once a value has been pressed, where several can be. */
export const toggled = <T,>(chosen: readonly T[], value: T) =>
  chosen.includes(value) ? chosen.filter((each) => each !== value) : [...chosen, value];
