import type { TasteBucket } from '@dial/shared';
import { TASTE_LABELS, TasteMark } from '@/components/TasteMark/TasteMark';
import { haptics } from '@/lib/haptics';
import { cn } from '@/lib/utils';

/** Too fast beside too slow, and each pair in a row. */
const TASTES: readonly TasteBucket[] = [
  'sour',
  'bitter',
  'balanced',
  'both_sour_bitter',
  'watery',
  'syrupy',
];

/**
 * How a brew tasted, as six large buttons (docs/spec.md, "Taste and the next shot"). What an answer
 * does is `setTaste`'s (`lib/brewAdvice.ts`).
 */
export function TasteQuestion({
  value,
  onAnswer,
}: {
  value: TasteBucket | null;
  onAnswer: (taste: TasteBucket) => void;
}) {
  return (
    <fieldset className="min-w-0">
      <legend className="sr-only">How did it taste?</legend>
      <div className="grid grid-cols-2 gap-2">
        {TASTES.map((taste) => {
          const on = taste === value;
          return (
            <button
              key={taste}
              type="button"
              aria-pressed={on}
              onClick={() => {
                haptics.selection();
                onAnswer(taste);
              }}
              className={cn(
                'flex min-h-14 min-w-0 items-center gap-2.5 rounded-2xl border px-3.5 py-2 text-left font-medium outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/60',
                on
                  ? 'border-brand bg-brand/10'
                  : 'border-transparent bg-foreground/[0.06] active:bg-foreground/[0.12]',
              )}
            >
              <TasteMark taste={taste} decorative className="size-5" />
              <span className="wrap-anywhere min-w-0 leading-tight">{TASTE_LABELS[taste]}</span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
