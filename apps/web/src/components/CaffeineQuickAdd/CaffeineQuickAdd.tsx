import { BottomSheet } from '@/components/BottomSheet/BottomSheet';
import { drinkPreset } from '@/lib/caffeineActions';
import { mgText } from '@/lib/caffeineText';
import { useCaffeinePresets } from '@/lib/caffeinePresets';

/** The user's usual drinks, one tap each: logged as drunk now, with Undo. */
export function CaffeinePresets({ onAdded }: { onAdded?: () => void }) {
  const presets = useCaffeinePresets();
  return (
    <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(8.5rem,100%),1fr))] gap-2">
      {presets.map((preset) => (
        <li key={preset.id} className="flex">
          <button
            type="button"
            onClick={() => {
              onAdded?.();
              drinkPreset(preset);
            }}
            className="flex min-h-14 w-full min-w-0 flex-col justify-center rounded-2xl border bg-card px-3.5 py-2 text-left outline-none transition-colors hover:bg-foreground/[0.04] focus-visible:ring-[3px] focus-visible:ring-ring/60 active:bg-foreground/[0.08]"
          >
            <span className="wrap-anywhere font-medium leading-snug">{preset.label}</span>
            <span className="text-muted-foreground text-sm tabular-nums">
              {mgText(preset.caffeineMg)}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Adds a drink from outside, from any page (docs/spec.md, "Caffeine"). */
export function CaffeineQuickAdd({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <BottomSheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title="What did you drink?"
    >
      <div className="pb-1">
        <CaffeinePresets onAdded={onClose} />
      </div>
    </BottomSheet>
  );
}
