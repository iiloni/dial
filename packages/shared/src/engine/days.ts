/** An instant as a row or a clock has it: ISO 8601 text, a `Date` or epoch milliseconds. */
export type Instant = string | number | Date;

const DAY_MS = 86_400_000;

export function instantMs(instant: Instant) {
  const ms = new Date(instant).getTime();
  if (Number.isNaN(ms)) throw new RangeError(`Not an instant: ${instant}`);
  return ms;
}

// Making a formatter is slow and a chart needs hundreds of days. The locale only fixes the digits.
const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(zone: string) {
  let formatter = formatters.get(zone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US-u-ca-gregory-nu-latn', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    // The server sees any zone a user names, in any capitals, so the cache must not grow for good.
    if (formatters.size >= 100) formatters.clear();
    formatters.set(zone, formatter);
  }
  return formatter;
}

/**
 * The local date and time of an instant as a number of days since 1970-01-01, with the time of day
 * as the fraction (docs/algorithms.md, "Days").
 */
export function localDay(instant: Instant, zone: string) {
  const ms = instantMs(instant);
  const parts: Partial<Record<Intl.DateTimeFormatPartTypes, number>> = {};
  for (const { type, value } of formatterFor(zone).formatToParts(ms)) parts[type] = Number(value);
  const { year = 0, month = 1, day, hour, minute, second } = parts;
  const local = Date.UTC(year, month - 1, day, hour, minute, second);
  return (local + (((ms % 1000) + 1000) % 1000)) / DAY_MS;
}

/** The day number of a `YYYY-MM-DD` date, which is its midnight. */
export function dayNumber(date: string) {
  return instantMs(`${date}T00:00:00.000Z`) / DAY_MS;
}

/** The calendar date of an instant in a zone, as `YYYY-MM-DD`. */
export function localDate(instant: Instant, zone: string) {
  return new Date(Math.floor(localDay(instant, zone)) * DAY_MS).toISOString().slice(0, 10);
}

/** Whole days since the bag was opened, or null when it has not been. Frozen time counts. */
export function daysSinceOpened(openedDate: string | null, at: Instant, zone: string) {
  if (openedDate === null) return null;
  return Math.max(0, Math.floor(localDay(at, zone)) - dayNumber(openedDate));
}
