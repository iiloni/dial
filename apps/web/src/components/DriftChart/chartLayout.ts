import type { Grinder } from '@dial/shared';
import type { AxisTick, Plot } from '@/components/Chart/Chart';
import { settingText } from '@/lib/brewText';
import { linearScale, niceTicks, type Scale } from '@/lib/chartScale';
import type { DriftView } from '@/lib/driftView';

/** Fewer days than this would spread a day's shots over the whole chart. */
const LEAST_DAYS = 5;

export type ChartLayout = {
  plot: Plot;
  x: Scale;
  y: Scale;
  xTicks: AxisTick[];
  yTicks: AxisTick[];
};

/**
 * Where everything goes, in pixels. **Finer is at the top on every grinder** (docs/spec.md,
 * "Drift"), so the scale runs down where a higher number is finer and up where a lower one is.
 * `text` is one `rem` of text, as large as the phone draws it.
 */
export function chartLayout(
  { marks, events, lines }: Pick<DriftView, 'marks' | 'events' | 'lines'>,
  { scaleStep, scaleDirection }: Pick<Grinder, 'scaleStep' | 'scaleDirection'>,
  { width, height, text }: { width: number; height: number; text: number },
): ChartLayout {
  const line = text * 0.95;
  const charWidth = text * 0.6875 * 0.58;

  const ages = [...marks, ...events].map(({ age }) => age);
  const middle = (Math.min(...ages) + Math.max(...ages)) / 2;
  const reach = Math.max(LEAST_DAYS / 2, (Math.max(...ages) - Math.min(...ages)) / 2 + 0.5);
  const fromAge = Math.max(0, middle - reach);
  const toAge = Math.max(fromAge + LEAST_DAYS, middle + reach);

  const grinds = [
    ...marks.map(({ adjusted }) => adjusted),
    ...lines.flatMap(({ from, to }) => [from.grind, to.grind]),
  ];
  const low = Math.min(...grinds);
  const high = Math.max(...grinds);
  // So that one grind, or two a step apart, does not fill the chart from end to end.
  const room = Math.max((high - low) * 0.08, scaleStep * 1.5);
  const range = [low - room, high + room] as const;
  const values = niceTicks(...range, height < text * 14 ? 3 : 5).filter(
    (value) => value >= range[0] && value <= range[1],
  );
  const labels = values.map((value) => settingText(value));

  const plot: Plot = {
    left: Math.max(...labels.map(({ length }) => length)) * charWidth + 10,
    right: width - 6,
    top: line * 1.4,
    bottom: height - line * 2.4,
  };
  const x = linearScale([fromAge, toAge], [plot.left, plot.right]);
  const ends =
    scaleDirection === 'higher_is_finer' ? [plot.bottom, plot.top] : [plot.top, plot.bottom];
  const y = linearScale(range, ends as [number, number]);
  const days = Math.min(toAge - fromAge, (plot.right - plot.left) / (charWidth * 8));
  return {
    plot,
    x,
    y,
    xTicks: niceTicks(fromAge, toAge, days)
      .filter((day) => day >= fromAge && day <= toAge)
      .map((day) => ({ at: x(day), label: settingText(day) })),
    yTicks: values.map((value, index) => ({ at: y(value), label: labels[index] ?? '' })),
  };
}
