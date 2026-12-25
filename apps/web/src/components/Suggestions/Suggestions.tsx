import { haptics } from '@/lib/haptics';

/** What the bar has already that fits what is typed, a tap each. The field keeps the focus. */
export function Suggestions({
  values,
  onPick,
}: {
  values: readonly string[];
  onPick: (value: string) => void;
}) {
  if (values.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {values.map((value) => (
        <button
          key={value}
          type="button"
          onPointerDown={(event) => event.preventDefault()}
          // Safari takes the focus on mousedown.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            haptics.selection();
            onPick(value);
          }}
          className="wrap-anywhere min-h-11 rounded-xl border px-3.5 py-2 text-left text-sm outline-none transition-colors hover:bg-foreground/[0.04] focus-visible:ring-[3px] focus-visible:ring-ring/60"
        >
          {value}
        </button>
      ))}
    </div>
  );
}
