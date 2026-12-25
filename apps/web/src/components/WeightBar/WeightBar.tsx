import type { BagFacts } from '@/lib/bagFacts';
import { gramsText } from '@/lib/cellarText';
import { cn } from '@/lib/utils';

/**
 * How much of a bag is left: what is on the counter, then what is frozen, of what it came with.
 * It repeats the weights beside it, so assistive technology does without it.
 */
export function WeightBar({ facts, large = false }: { facts: BagFacts; large?: boolean }) {
  const { bag, frozen } = facts;
  const { remainingWeightGrams: counter, initialWeightGrams } = bag;
  // A weight set by hand can be more than the bag came with.
  const whole = Math.max(initialWeightGrams, counter + frozen);
  const part = 'h-full min-w-1 rounded-full';
  const width = (grams: number) => ({ width: `${(100 * grams) / whole}%` });
  return (
    <div
      aria-hidden
      data-weight-bar=""
      className={cn(
        'flex w-full gap-0.5 overflow-hidden rounded-full bg-foreground/[0.09]',
        large ? 'h-2.5' : 'h-1.5',
      )}
    >
      {counter > 0 && <div className={cn(part, 'bg-foreground/75')} style={width(counter)} />}
      {frozen > 0 && <div className={cn(part, 'bg-fresh-frozen')} style={width(frozen)} />}
    </div>
  );
}

/**
 * What is left of a bag in words: what is on the counter, with the frozen beans beside it. One that
 * is all frozen says only that.
 */
export function BagWeight({ facts, large = false }: { facts: BagFacts; large?: boolean }) {
  const { bag, frozen } = facts;
  const { remainingWeightGrams: counter } = bag;
  const allFrozen = counter === 0 && frozen > 0;
  const main = large ? 'font-display text-4xl tracking-[-0.02em]' : 'text-lg';
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-1.5 tabular-nums leading-tight">
      {!allFrozen && <span className={cn('font-semibold', main)}>{gramsText(counter)}</span>}
      {allFrozen && <span className={cn('font-semibold', main)}>{gramsText(frozen)}</span>}
      {frozen > 0 && (
        <span className={cn('font-medium text-fresh-frozen', large ? 'text-lg' : 'text-sm')}>
          {allFrozen ? 'frozen' : `+ ${gramsText(frozen)} frozen`}
        </span>
      )}
    </span>
  );
}
