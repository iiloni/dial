import type { TasteBucket } from '@dial/shared';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export const TASTE_LABELS: Record<TasteBucket, string> = {
  balanced: 'Balanced',
  sour: 'Sour / Sharp',
  bitter: 'Bitter / Harsh',
  both_sour_bitter: 'Both Sour & Bitter',
  watery: 'Watery',
  syrupy: 'Syrupy',
};

const MARKS: Record<TasteBucket, { color: string; shape: ReactNode; hollow?: boolean }> = {
  balanced: { color: 'text-taste-balanced', shape: <circle cx="8" cy="8" r="5.5" /> },
  sour: { color: 'text-taste-sour', shape: <path d="M8 2.5 14 13.5H2Z" /> },
  bitter: { color: 'text-taste-bitter', shape: <path d="M8 13.5 2 2.5h12Z" /> },
  both_sour_bitter: { color: 'text-taste-both', shape: <path d="M8 1.5 14.5 8 8 14.5 1.5 8Z" /> },
  watery: { color: 'text-taste-watery', shape: <circle cx="8" cy="8" r="5.5" />, hollow: true },
  syrupy: { color: 'text-taste-syrupy', shape: <path d="M3 3h10v10H3Z" /> },
};

/** What draws a taste in a 16 by 16 box: its shape, and the attributes and color around it. */
export function tasteGlyph(taste: TasteBucket | null, frozen = false) {
  const mark = taste && MARKS[taste];
  const hollow = frozen || mark?.hollow;
  const isOutline = !mark || !!hollow;
  return {
    shape: mark ? mark.shape : <path d="M4.5 8h7" strokeLinecap="round" />,
    /** Drawn by its outline alone, so an edge around it has to be wider. */
    isOutline,
    color: frozen ? 'text-fresh-frozen' : (mark?.color ?? 'text-muted-foreground'),
    paint: {
      fill: hollow ? 'none' : 'currentColor',
      stroke: 'currentColor',
      strokeWidth: isOutline ? 2 : 0,
      strokeLinejoin: 'round',
      strokeDasharray: frozen ? '2.6 1.8' : undefined,
    },
  } as const;
}

/**
 * How a brew tasted, as its shape and color (docs/branding.md, "Taste"): a short dash for one not
 * tasted. A brew ground from frozen keeps the shape, drawn hollow and dashed in the frozen color.
 * It has the name for a screen reader, unless `decorative` because the word stands beside it.
 */
export function TasteMark({
  taste,
  frozen = false,
  decorative = false,
  className,
}: {
  taste: TasteBucket | null;
  frozen?: boolean;
  decorative?: boolean;
  className?: string;
}) {
  const { shape, paint, color } = tasteGlyph(taste, frozen);
  const label = `${taste ? TASTE_LABELS[taste] : 'Not tasted'}${frozen ? ', ground from frozen' : ''}`;
  return (
    // biome-ignore lint/a11y/noSvgWithoutTitle: Named by `aria-label`, unless the word stands beside it.
    <svg
      viewBox="0 0 16 16"
      {...(decorative ? { 'aria-hidden': true } : { role: 'img', 'aria-label': label })}
      data-taste={taste ?? 'none'}
      data-frozen={frozen || undefined}
      {...paint}
      className={cn('size-4 shrink-0', color, className)}
    >
      {shape}
    </svg>
  );
}
