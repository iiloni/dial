import type { BrewLog, Grinder, GuidedField } from '@dial/shared';
import type { GuidedRecommendation } from '@dial/shared/engine/guided';
import { snap } from '@dial/shared/engine/scale';
import { type ReactNode, useEffect, useRef } from 'react';
import { Stepper } from '@/components/Stepper/Stepper';
import { TASTE_LABELS, TasteMark } from '@/components/TasteMark/TasteMark';
import { Button } from '@/components/ui/button';
import { decimalsOf, settingText } from '@/lib/brewText';
import { gramsText } from '@/lib/cellarText';

const NAMES: Record<GuidedField, string> = {
  doseGrams: 'Dose',
  grindSetting: 'Grind',
  yieldGrams: 'In the cup',
};

/**
 * What follows from a shot's taste, for Guided: why, and the value for the next shot, which can be
 * moved before it is taken over. The headline is the sheet's title, and its buttons the footer.
 */
export function Advice({
  brew,
  recommendation: { field, from },
  why,
  grinder,
  value,
  onChange,
  onRetaste,
}: {
  brew: BrewLog;
  recommendation: GuidedRecommendation;
  why: string;
  grinder: Grinder | null;
  /** Null where there is nothing to set. */
  value: number | null;
  onChange: (value: number) => void;
  /** Asks for the taste again. */
  onRetaste: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  // The button that was pressed is gone, and a screen reader goes on from here.
  useEffect(() => box.current?.focus({ preventScroll: true }), []);
  const { tasteBucket: taste } = brew;
  let stepper: ReactNode = null;
  if (field && value !== null) {
    const props = { large: true, label: `Next ${NAMES[field].toLowerCase()}`, value, onChange };
    if (field !== 'grindSetting')
      stepper = (
        <Stepper
          {...props}
          unit="g"
          step={field === 'doseGrams' ? 0.1 : 1}
          digits={1}
          trim={field === 'yieldGrams'}
          min={field === 'doseGrams' ? 0.1 : 1}
          max={field === 'doseGrams' ? 1000 : 5000}
        />
      );
    else if (grinder)
      stepper = (
        <Stepper
          {...props}
          step={grinder.scaleStep}
          digits={Math.max(decimalsOf(grinder.scaleStep), decimalsOf(value))}
          min={grinder.scaleMin}
          max={snap(grinder.scaleMax, grinder)}
          onChange={(next) => onChange(snap(next, grinder))}
        />
      );
  }
  return (
    // biome-ignore lint/a11y/useSemanticElements: Nothing here is a form.
    <div
      ref={box}
      role="group"
      tabIndex={-1}
      aria-label="Advice"
      // On a phone on its side the taste stands beside the sentence, so the title clears the toast.
      className="grid gap-x-4 gap-y-3 outline-none side:short:grid-cols-[minmax(0,1fr)_auto]"
    >
      <p className="text-pretty text-base leading-snug">{why}</p>
      {field && stepper && (
        <div className="flex items-center gap-3 pt-1 side:short:col-span-2">
          <div className="min-w-0 flex-1 pl-1">
            <p aria-hidden className="font-medium leading-tight">
              {NAMES[field]}
            </p>
            {from !== null && (
              <p className="text-muted-foreground text-sm tabular-nums leading-tight">
                This shot{' '}
                {field === 'grindSetting'
                  ? settingText(from, grinder ?? undefined)
                  : gramsText(from)}
              </p>
            )}
          </div>
          <div className="w-[min(64%,15rem)]">{stepper}</div>
        </div>
      )}
      {taste && (
        <div className="flex items-center gap-2 pl-1 side:short:col-start-2 side:short:row-start-1 side:short:self-start">
          <TasteMark taste={taste} decorative />
          <span className="min-w-0 flex-1 text-sm">{TASTE_LABELS[taste]}</span>
          <Button
            type="button"
            variant="ghost"
            aria-label="Change the taste"
            className="h-11 rounded-xl text-brand"
            onClick={onRetaste}
          >
            Change
          </Button>
        </div>
      )}
    </div>
  );
}
