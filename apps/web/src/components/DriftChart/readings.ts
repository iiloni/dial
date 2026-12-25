import type { DriftView, EventMark, Mark } from '@/lib/driftView';
import type { ChartLayout } from './chartLayout';

/** Something in the chart that can be read, and where it is. */
export type Reading = { key: string; x: number; y: number } & (
  | { mark: Mark; event?: undefined }
  | { event: EventMark; mark?: undefined }
);

/** Half the size of a comfortable target for a finger, and what a mouse has to come near to. */
export const REACH = { touch: 24, mouse: 14 };

/** Marks closer than this lie on top of each other, and step aside by as much as shows them. */
const SAME = 3;
const ASIDE = [0, 5, -5];

/**
 * Where each mark goes. Those of two bags often share an age and a grind, so up to three stand side
 * by side: by a fraction of a day, never by any grind.
 */
export function placedMarks(marks: readonly Mark[], { x, y }: ChartLayout) {
  const taken = new Map<string, number>();
  return marks.map((mark) => {
    const at = { x: x(mark.age), y: y(mark.adjusted) };
    const spot = `${Math.round(at.x / SAME)} ${Math.round(at.y / SAME)}`;
    const before = taken.get(spot) ?? 0;
    taken.set(spot, before + 1);
    return { mark, x: at.x + (ASIDE[before % ASIDE.length] ?? 0), y: at.y };
  });
}

/** All of them in the order of their age, which is that of the arrow keys. */
export function readingsOf({ marks, events }: DriftView, layout: ChartLayout): Reading[] {
  const { x, plot } = layout;
  return [
    ...placedMarks(marks, layout).map((placed) => ({ key: placed.mark.key, ...placed })),
    ...events.map((event) => ({ key: event.key, event, x: x(event.age), y: plot.top - 6 })),
  ].sort((a, b) => a.x - b.x || a.y - b.y || (a.key < b.key ? -1 : 1));
}

/** What is within reach of a point, the nearest first. An event is a line from top to bottom. */
export function readingsNear(
  readings: readonly Reading[],
  point: { x: number; y: number },
  reach: number,
) {
  return readings
    .map((reading) => {
      const across = Math.abs(reading.x - point.x);
      const away = Math.hypot(across, reading.y - point.y);
      // Marks on its line come before it.
      return { reading, away: reading.event ? Math.min(away, across + reach / 2) : away };
    })
    .filter(({ away }) => away <= reach)
    .sort((a, b) => a.away - b.away)
    .map(({ reading }) => reading);
}
