import type { CaffeineEntry } from '@dial/shared';
import type { ActiveCaffeine, CaffeineCurve } from '@dial/shared/engine/caffeine';
import { dayNumber, instantAt, localDate, localDay } from '@dial/shared/engine/days';
import { fix6, roundTo } from '@dial/shared/engine/rounding';

/** What the caffeine page shows of the engine's numbers: its days, its hours and its axis. */

const HOUR_MS = 3_600_000;

export type DrinkDay = { date: string; entries: CaffeineEntry[] };

/**
 * The newest `count` days with a drink, in the bar's zone. `entries` come newest first, so a long
 * history is read only as far as it is shown.
 */
export function drinkDays(entries: readonly CaffeineEntry[], zone: string, count: number) {
  const days: DrinkDay[] = [];
  for (const entry of entries) {
    if (entry.deletedAt !== null) continue;
    const date = localDate(entry.consumedAt, zone);
    const last = days.at(-1);
    if (last?.date === date) last.entries.push(entry);
    else if (days.length === count) return { days, hasMore: true };
    else days.push({ date, entries: [entry] });
  }
  return { days, hasMore: false };
}

/** Whether there is anything to draw: a curve that never reaches 1 mg is a flat line. */
export const isFlat = ({ points }: CaffeineCurve) => points.every(({ mg }) => roundTo(mg, 0) === 0);

/** The value of the curve at the last of its points up to an instant. */
export function pointAt({ points }: CaffeineCurve, at: number) {
  let found = points[0] as ActiveCaffeine;
  for (const point of points) {
    if (point.at > at) break;
    found = point;
  }
  return found;
}

/** The point nearest to an instant, for a pointer over the curve. */
export function nearestPoint({ points }: CaffeineCurve, at: number) {
  let found = points[0] as ActiveCaffeine;
  // The later of two at one instant, which is the one after the drink.
  for (const point of points) if (Math.abs(point.at - at) <= Math.abs(found.at - at)) found = point;
  return found;
}

export type HourRow = ActiveCaffeine & { is: 'hour' | 'now' | 'bedtime' };

/** The curve by the hour, with now and bedtime where they fall, for its table. */
export function hourRows(curve: CaffeineCurve): HourRow[] {
  const start = curve.points[0]?.at ?? 0;
  const end = curve.points.at(-1)?.at ?? 0;
  const rows: HourRow[] = [
    { ...curve.now, is: 'now' },
    { ...curve.bedtime, is: 'bedtime' },
  ];
  // Hours gone by rather than hours on the clock, so none is missed or doubled as clocks change.
  for (let at = start; at <= end; at += HOUR_MS)
    if (at !== curve.now.at && at !== curve.bedtime.at)
      rows.push({ ...pointAt(curve, at), is: 'hour' });
  return rows.sort((a, b) => a.at - b.at);
}

/** The local hours an axis names, at most `count` of them: every 3, 6, 12 or 24 hours. */
export function hourTicks(start: number, end: number, zone: string, count: number) {
  const first = Math.floor(localDay(start, zone));
  const hours = (end - start) / HOUR_MS;
  const every = [3, 6, 12].find((each) => hours / each < count) ?? 24;
  const ticks: number[] = [];
  for (let hour = 0; ; hour += every) {
    const at = instantAt(first + hour / 24, zone);
    if (at > end) return ticks;
    if (at >= start) ticks.push(at);
  }
}

/** A date and a time of day as fields have them, in the bar's zone. */
export type LocalTime = { date: string; time: string };

export function localTime(at: number | string, zone: string): LocalTime {
  const day = localDay(at, zone);
  const minutes = Math.floor(fix6((day - Math.floor(day)) * 1440));
  const pad = (value: number) => String(value).padStart(2, '0');
  return {
    date: localDate(at, zone),
    time: `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`,
  };
}

/** The other way round, in epoch milliseconds. */
export function instantOf({ date, time }: LocalTime, zone: string) {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);
  return instantAt(dayNumber(date) + (hours * 60 + minutes) / 1440, zone);
}
