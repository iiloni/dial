import { dayNumber, type Instant, instantAt, localDay } from '@dial/shared/engine/days';

/**
 * An instant moved to another date in the zone, at the same time of day: a portion's dates are
 * picked as days, and kept as instants. Never later than now.
 */
export function onDate(instant: Instant, date: string, zone: string, now: number) {
  const day = localDay(instant, zone);
  const moved = instantAt(dayNumber(date) + (day - Math.floor(day)), zone);
  return new Date(Math.min(moved, now)).toISOString();
}
