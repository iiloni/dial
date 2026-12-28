import type { LucideIcon } from 'lucide-react';
import { type ReactNode, useId } from 'react';
import { cn } from '@/lib/utils';

type SectionProps = {
  title: string;
  /** A line under the section, for what its settings affect. */
  description?: ReactNode;
  /** A compact control at the end of the title line, such as an icon button that adds a row. */
  action?: ReactNode;
  children: ReactNode;
  className?: string;
};

/** A titled group of settings on one card. Rows inside it are divided by hairlines, and its buttons are round. */
export function SettingsSection({ title, description, action, children, className }: SectionProps) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={cn('flex flex-col gap-2', className)}>
      <div className="flex items-center gap-2 px-4">
        <h2 id={id} className="min-w-0 flex-1 font-medium text-muted-foreground text-sm">
          {title}
        </h2>
        {action}
      </div>
      <div
        data-slide-card=""
        className="flex flex-col divide-y divide-foreground/[0.06] rounded-2xl bg-foreground/[0.05] [&_[data-slot=button]]:rounded-full"
      >
        {children}
      </div>
      {description && <p className="px-4 text-muted-foreground text-xs">{description}</p>}
    </section>
  );
}

type RowProps = {
  icon?: LucideIcon;
  label: ReactNode;
  description?: ReactNode;
  /**
   * Lets the description take several lines, and leaves the label more room before a wide control,
   * such as a stepper, goes under it.
   */
  roomy?: boolean;
  /** The row's control, at its end. */
  children?: ReactNode;
};

/** One setting: its name (and a line about it) with its control at the end. */
export function SettingsRow({ icon: Icon, label, description, roomy, children }: RowProps) {
  return (
    // At a very large font the control goes under a label that would break in the middle of a word.
    <div className="flex min-h-14 flex-wrap items-center gap-3 px-4 py-3">
      {Icon && <Icon className="size-5 shrink-0 text-muted-foreground" aria-hidden />}
      <div className={cn('min-w-0 flex-1', roomy ? 'basis-[4.7rlh]' : 'basis-[3.8rlh]')}>
        <p className="wrap-anywhere font-medium">{label}</p>
        {description && (
          <p className={cn('text-muted-foreground text-sm', !roomy && 'truncate')}>{description}</p>
        )}
      </div>
      {children}
    </div>
  );
}
