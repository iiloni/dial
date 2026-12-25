import type { FreshnessBadge } from '@dial/shared/engine/freshness';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** What a badge says at a glance: a bag's freshness, or `neutral` for a fact with no color. */
export type BadgeTone = FreshnessBadge['kind'] | 'neutral';

const TONES: Record<BadgeTone, string> = {
  resting: 'text-fresh-resting',
  peak: 'text-fresh-peak',
  aging: 'text-fresh-aging',
  frozen: 'text-fresh-frozen',
  opened: 'text-muted-foreground',
  undated: 'text-muted-foreground',
  neutral: 'text-muted-foreground',
};

/**
 * A short fact as a pill: "Peak · 12d". The words say it and the color repeats it, so never a badge
 * without text. Outlined rather than filled: muted text falls short of 4.5:1 on a gray fill.
 */
export function Badge({ tone = 'neutral', children }: { tone?: BadgeTone; children: ReactNode }) {
  return (
    <span
      data-tone={tone}
      className={cn(
        'inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded-full border border-current/35 px-2 font-medium text-xs tabular-nums',
        TONES[tone],
      )}
    >
      {children}
    </span>
  );
}
