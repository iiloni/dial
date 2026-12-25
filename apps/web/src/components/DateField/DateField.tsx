import { Calendar, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { DatePicker } from '@/components/DatePicker/DatePicker';
import { IconButton } from '@/components/IconButton/IconButton';
import { agoText, dateText } from '@/lib/cellarText';
import { haptics } from '@/lib/haptics';

/**
 * A date that can also be unknown, in a form: a button that says it, and how long ago it is, over
 * a month to pick from. Picking one folds the month away.
 */
export function DateField({
  label,
  value,
  onChange,
  today,
  min,
  max = today,
  empty = 'Not known',
  required = false,
}: {
  label: string;
  value: string | null;
  onChange: (value: string | null) => void;
  /** In the bar's zone. */
  today: string;
  min?: string;
  max?: string;
  /** What it says without a date. */
  empty?: string;
  /** Leaves out the button that empties it. */
  required?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const field = useRef<HTMLDivElement>(null);
  // The month opens below the field, which in a sheet is often out of sight.
  useEffect(() => {
    if (open) field.current?.scrollIntoView({ block: 'nearest' });
  }, [open]);
  return (
    <div ref={field} className="flex min-w-0 scroll-my-2 flex-col gap-2">
      <p id={id} className="font-medium text-sm">
        {label}
      </p>
      <div className="rounded-2xl border bg-card">
        <div className="flex items-center">
          <button
            type="button"
            aria-labelledby={`${id} ${id}-value`}
            aria-expanded={open}
            onClick={() => {
              haptics.selection();
              setOpen(!open);
            }}
            className="-my-px flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-2xl px-4 py-2 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/60"
          >
            <Calendar className="size-5 shrink-0 text-muted-foreground" aria-hidden />
            <span id={`${id}-value`} className="flex min-w-0 flex-wrap gap-x-2 tabular-nums">
              {value ? (
                <>
                  <span className="font-medium">{dateText(value, today)}</span>
                  <span className="text-muted-foreground">{agoText(value, today)}</span>
                </>
              ) : (
                <span className="text-muted-foreground">{empty}</span>
              )}
            </span>
          </button>
          {value && !required && (
            <IconButton
              label={`Clear ${label.toLowerCase()}`}
              className="mr-0.5 text-muted-foreground"
              onClick={() => {
                haptics.selection();
                onChange(null);
              }}
            >
              <X />
            </IconButton>
          )}
        </div>
        {open && (
          <DatePicker
            value={value ?? ''}
            today={today}
            min={min}
            max={max}
            onChange={(date) => {
              onChange(date);
              setOpen(false);
            }}
            className="fade-in-0 animate-in border-t p-1 duration-200"
          />
        )}
      </div>
    </div>
  );
}
