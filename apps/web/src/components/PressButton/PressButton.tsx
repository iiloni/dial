import type { ComponentProps } from 'react';
import { press } from '@/lib/press';
import { cn } from '@/lib/utils';

/**
 * A row or card that is pressed as a whole, or the part of one that opens something: it shrinks a
 * little under the finger. A button beside it in the same card is a button of its own.
 *
 * While it is smaller, `after:` keeps its whole place to press: a finger at its very edge would
 * otherwise lift beside it, and the tap be lost.
 */
export function PressButton({ className, ...props }: ComponentProps<'button'>) {
  return (
    <button
      type="button"
      onPointerDown={press}
      className={cn(
        'data-pressed:after:-inset-[2%] relative text-left outline-none transition-colors hover:bg-foreground/[0.03] focus-visible:ring-[3px] focus-visible:ring-ring/60 data-pressed:after:absolute',
        className,
      )}
      {...props}
    />
  );
}
