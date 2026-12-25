import type { BrewLog, Grinder } from '@dial/shared';
import { snap } from '@dial/shared/engine/scale';
import { Stepper } from '@/components/Stepper/Stepper';
import { nextGrindOf, setNextGrind } from '@/lib/brewAdvice';
import { decimalsOf } from '@/lib/brewText';
import { useSettledValue } from '@/lib/settledValue';

/**
 * Streamlined's Next shot: the grind for the brew after this one, set by hand. It starts from this
 * brew's, and only what is set is kept.
 */
export function NextShot({ brew, grinder }: { brew: BrewLog; grinder: Grinder }) {
  const { scaleMin, scaleMax, scaleStep } = grinder;
  const own = nextGrindOf(brew);
  const [value, change] = useSettledValue(own ?? brew.grindSetting, (next) => {
    if (next !== null) setNextGrind(brew.id, next);
  });
  return (
    <div className="flex items-center gap-3 pt-4">
      <div className="min-w-0 flex-1 pl-1">
        <p aria-hidden className="font-medium leading-tight">
          {brew.archetype === 'espresso' ? 'Next shot' : 'Next brew'}
        </p>
        <p className="text-muted-foreground text-sm leading-tight">
          {value === null || (own === null && value === brew.grindSetting)
            ? 'The same grind'
            : 'The grind to start at'}
        </p>
      </div>
      <Stepper
        large
        label="Next grind"
        className="w-[min(60%,15rem)]"
        step={scaleStep}
        digits={Math.max(decimalsOf(scaleStep), decimalsOf(value ?? scaleMin))}
        min={scaleMin}
        max={snap(scaleMax, grinder)}
        start={snap((scaleMin + scaleMax) / 2, grinder)}
        value={value}
        onChange={(next) => change(snap(next, grinder))}
      />
    </div>
  );
}
