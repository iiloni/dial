import { type ReactNode, useId } from 'react';
import { cn } from '@/lib/utils';

/**
 * A neutral card under a heading, for one subject of a page or an open view: a bag's portions, a
 * day's drinks. Cards never take a color (docs/branding.md). `flush` lets rows or a chart reach
 * its edges, with hairlines between them.
 */
export function SectionCard({
  title,
  label,
  action,
  flush = false,
  className,
  children,
}: {
  title?: string;
  /** Names it for a screen reader, where what is in it says enough without a heading. */
  label?: string;
  /** A compact control at the end of the heading, such as an icon button. */
  action?: ReactNode;
  flush?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section
      aria-label={title ? undefined : label}
      aria-labelledby={title && id}
      className={cn('flex min-w-0 flex-col gap-2', className)}
    >
      {(title || action) && (
        <div className="flex min-h-6 items-center gap-2 px-1">
          <h3 id={id} className="min-w-0 flex-1 font-display font-semibold text-base">
            {title}
          </h3>
          {action}
        </div>
      )}
      <div
        data-slide-card=""
        className={cn(
          'min-w-0 rounded-2xl border bg-card text-card-foreground',
          flush ? 'divide-y overflow-hidden' : 'p-4',
        )}
      >
        {children}
      </div>
    </section>
  );
}
