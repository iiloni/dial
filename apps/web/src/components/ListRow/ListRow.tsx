import { ChevronRight, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * One thing in a list, in a flush `SectionCard`: its name, a line about it, and what matters about
 * it at the end. With `onPress` the whole row opens it, and a chevron says so; any other control
 * then belongs in the view it opens, not in the row.
 */
export function ListRow({
  icon: Icon,
  leading,
  title,
  subtitle,
  trailing,
  current = false,
  onPress,
}: {
  icon?: LucideIcon;
  /** In the icon's place: a photo, or a `TasteMark`. */
  leading?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  /** A `Badge`, a number, or a control where the row itself is not one. */
  trailing?: ReactNode;
  /** Whether its view is the open one. */
  current?: boolean;
  onPress?: () => void;
}) {
  const content = (
    <>
      {Icon ? <Icon className="size-5 shrink-0 text-muted-foreground" aria-hidden /> : leading}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate font-medium">{title}</span>
        {subtitle && (
          <span className="truncate text-muted-foreground text-sm tabular-nums">{subtitle}</span>
        )}
      </span>
      {trailing && <span className="flex shrink-0 items-center tabular-nums">{trailing}</span>}
      {onPress && <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />}
    </>
  );
  const row = 'flex min-h-14 w-full min-w-0 items-center gap-3 px-4 py-3 text-left';
  if (!onPress) return <div className={row}>{content}</div>;
  return (
    <button
      type="button"
      aria-current={current || undefined}
      onClick={onPress}
      className={cn(
        row,
        'outline-none transition-colors hover:bg-foreground/[0.03] focus-visible:ring-[3px] focus-visible:ring-ring/60 focus-visible:ring-inset',
        current && 'bg-foreground/[0.05]',
      )}
    >
      {content}
    </button>
  );
}
