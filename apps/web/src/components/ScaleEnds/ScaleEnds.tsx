import type { GrinderScale } from '@dial/shared/engine/scale';
import { settingText } from '@/lib/gearText';
import { cn } from '@/lib/utils';

/** From a fine grind to a coarse one. Drawn out in full, so that Tailwind finds each. */
const GRAINS = ['size-1', 'size-1.5', 'size-2', 'size-2.5', 'size-3', 'size-3.5', 'size-4'];

/**
 * Which end of a grinder's scale is which: its lowest and highest setting, each with its word, over
 * grains that grow towards the coarse one.
 */
export function ScaleEnds({ scale }: { scale: GrinderScale }) {
  const lowIsFine = scale.scaleDirection === 'lower_is_finer';
  const end = (value: number, isFine: boolean, className?: string) => (
    <p className={cn('flex min-w-0 flex-col', className)}>
      <span className="font-semibold text-lg tabular-nums leading-tight">{settingText(value)}</span>
      <span className="text-muted-foreground text-sm">{isFine ? 'Finest' : 'Coarsest'}</span>
    </p>
  );
  return (
    <div className="flex items-center gap-4">
      {end(scale.scaleMin, lowIsFine)}
      <span
        aria-hidden
        className={cn(
          'flex min-w-0 flex-1 items-center justify-between',
          !lowIsFine && 'flex-row-reverse',
        )}
      >
        {GRAINS.map((size) => (
          <span key={size} className={cn('shrink rounded-full bg-foreground/25', size)} />
        ))}
      </span>
      {end(scale.scaleMax, !lowIsFine, 'text-right')}
    </div>
  );
}
