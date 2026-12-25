import { type ReactNode, useId, useRef } from 'react';
import { pageMeasure } from '@/lib/layout';
import { useElementWidth } from '@/lib/media';
import { cn } from '@/lib/utils';

/**
 * What charts drawn by hand share: a frame that knows its width, axes and the table that says the
 * same to a screen reader. They are drawn in CSS pixels, so lines and text never stretch. What a
 * chart shows is its own; the arithmetic is in `lib/chartScale.ts`.
 */

/** Where the marks go, in pixels from the top left of the chart. */
export type Plot = { left: number; right: number; top: number; bottom: number };

/** Before it is measured, and in tests, which measure nothing. */
const USUAL_WIDTH = 320;

/** The text of axes and marks, which grows with the system's font: give it room by `pageMeasure` (`lib/layout.ts`). */
export const CHART_TEXT = 'fill-muted-foreground text-[0.6875rem] tabular-nums';

export function ChartFrame({
  label,
  height,
  table,
  overlay,
  className,
  children,
}: {
  /** Says what the chart shows, in a sentence. */
  label: string;
  height: number;
  /** A `ChartTable` with the same values. */
  table: ReactNode;
  /** HTML over the drawing, such as a readout, given the same width. */
  overlay?: (width: number) => ReactNode;
  className?: string;
  children: (width: number) => ReactNode;
}) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const width = useElementWidth(box) || USUAL_WIDTH;
  return (
    <figure className={cn('min-w-0', className)}>
      <div ref={box} className="relative">
        <svg
          role="img"
          aria-labelledby={id}
          width={width}
          height={height}
          // Its own width must not hold the page open as it narrows.
          className="absolute inset-0 overflow-visible"
        >
          <title id={id}>{label}</title>
          <g aria-hidden>{children(width)}</g>
        </svg>
        <div style={{ height }} />
        {overlay?.(width)}
      </div>
      {table}
    </figure>
  );
}

export type AxisTick = { at: number; label: string };

/** Hairlines across the plot, with their values at the left. `at` is in pixels. */
export function YAxis({ ticks, plot }: { ticks: readonly AxisTick[]; plot: Plot }) {
  return ticks.map(({ at, label }) => (
    <g key={label}>
      <line
        x1={plot.left}
        x2={plot.right}
        y1={at}
        y2={at}
        strokeWidth={1}
        shapeRendering="crispEdges"
        className="stroke-border"
      />
      <text
        x={plot.left - 6}
        y={at}
        dominantBaseline="central"
        textAnchor="end"
        className={CHART_TEXT}
      >
        {label}
      </text>
    </g>
  ));
}

/** How far under the plot its values are, clear of the lowest one at the left. */
export const axisGap = (text: number) => text * 0.375;

/** Values under the plot, each centered on its place. At an edge it reaches into the card's padding. */
export function XAxis({ ticks, plot }: { ticks: readonly AxisTick[]; plot: Plot }) {
  const { rem, zoom } = pageMeasure.use();
  const text = rem * zoom;
  const furthest = (label: string) => plot.right + 14 - (label.length * text * 0.6875 * 0.58) / 2;
  return ticks.map(({ at, label }) => (
    <text
      key={at}
      x={Math.min(at, furthest(label))}
      y={plot.bottom + axisGap(text)}
      dominantBaseline="hanging"
      textAnchor="middle"
      className={CHART_TEXT}
    >
      {label}
    </text>
  ));
}

export type ChartRow = { key: string | number; name: ReactNode; cells: readonly ReactNode[] };

/** A chart's values as a table, for a screen reader (docs/spec.md, "Platform"). */
export function ChartTable({
  caption,
  headings,
  rows,
}: {
  caption: string;
  /** Of the names, and then of each cell. */
  headings: readonly string[];
  rows: readonly ChartRow[];
}) {
  return (
    // The box is what is hidden: a table itself takes the width its cells want.
    <div className="sr-only">
      <table>
        <caption>{caption}</caption>
        <thead>
          <tr>
            {headings.map((heading) => (
              <th key={heading} scope="col">
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ key, name, cells }) => (
            <tr key={key}>
              <th scope="row">{name}</th>
              {cells.map((cell, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: A cell is its column.
                <td key={index}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
