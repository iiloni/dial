import { tasteBucketSchema } from '@dial/shared';
import type { ReactNode } from 'react';
import { EventGlyph, SLOW_DASH } from '@/components/DriftChart/DriftChart';
import { TASTE_LABELS, TasteMark } from '@/components/TasteMark/TasteMark';
import type { DriftView } from '@/lib/driftView';

/** What each mark and line on the chart is, for those that are on it. */
export function DriftLegend({ view: { marks, events, lines } }: { view: DriftView }) {
  const thawed = marks.filter(({ brew }) => !brew.groundFrozen);
  const tastes = new Set(thawed.map(({ brew }) => brew.tasteBucket));
  const has = (type: string) => events.some(({ event }) => event.eventType === type);
  return (
    <ul aria-label="Legend" className="flex flex-wrap gap-x-4 gap-y-1.5 text-sm">
      {tasteBucketSchema.options
        .filter((taste) => tastes.has(taste))
        .map((taste) => (
          <Entry key={taste} sign={<TasteMark decorative taste={taste} />}>
            {TASTE_LABELS[taste]}
          </Entry>
        ))}
      {tastes.has(null) && <Entry sign={<TasteMark decorative taste={null} />}>Not tasted</Entry>}
      {thawed.length < marks.length && (
        <Entry sign={<TasteMark decorative taste="balanced" frozen />}>Ground from frozen</Entry>
      )}
      {lines.some(({ slowFed }) => !slowFed) && (
        <Entry sign={<LineSign />}>Trend of the balanced ones</Entry>
      )}
      {lines.some(({ slowFed }) => slowFed) && (
        <Entry sign={<LineSign dash={SLOW_DASH} />}>Trend, slow-fed</Entry>
      )}
      {has('swap_burrs') && <Entry sign={<EventSign type="swap_burrs" />}>Burrs swapped</Entry>}
      {has('adjust_zero') && (
        <Entry sign={<EventSign type="adjust_zero" />}>Zero point moved</Entry>
      )}
    </ul>
  );
}

function Entry({ sign, children }: { sign: ReactNode; children: string }) {
  return (
    <li className="flex items-center gap-1.5">
      {sign}
      {children}
    </li>
  );
}

const LineSign = ({ dash }: { dash?: string }) => (
  <svg aria-hidden viewBox="0 0 20 16" className="h-4 w-5 shrink-0 stroke-brand">
    <line
      x1={2}
      x2={18}
      y1={8}
      y2={8}
      strokeWidth={2}
      strokeLinecap="round"
      strokeDasharray={dash}
    />
  </svg>
);

const EventSign = ({ type }: { type: 'swap_burrs' | 'adjust_zero' }) => (
  <svg aria-hidden viewBox="-7 -15 14 20" className="h-5 w-3.5 shrink-0 text-muted-foreground">
    <EventGlyph type={type} height={5} />
  </svg>
);
