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

/** `localMs` as the calendar of the zone has it, which is slow to ask. */
function readLocalMs(ms: number, zone: string) {
  const parts: Partial<Record<Intl.DateTimeFormatPartTypes, number>> = {};
  for (const { type, value } of formatterFor(zone).formatToParts(ms)) parts[type] = Number(value);
  const { year = 0, month = 1, day, hour, minute, second } = parts;
  const local = Date.UTC(year, month - 1, day, hour, minute, second);
  return local + (((ms % 1000) + 1000) % 1000);
}

/** The offset of a zone at the start of a day in UTC, by zone and day. */
const offsets = new Map<string, number>();

function offsetAt(utcDay: number, zone: string) {
  const key = `${zone} ${utcDay}`;
  let offset = offsets.get(key);
  if (offset === undefined) {
    const start = utcDay * DAY_MS;
    offset = readLocalMs(start, zone) - start;
    // Some years of one bar. It must not grow for good, on a server that sees many.
    if (offsets.size >= 20_000) offsets.clear();
    offsets.set(key, offset);
  }
  return offset;
}

/**
 * What a clock in the zone shows, as the milliseconds at which a clock in UTC shows it. The ages of
 * thousands of brews ask this, so a day that starts and ends with the same offset has it all along:
 * no zone changes its clocks twice in a day.
 */
function localMs(ms: number, zone: string) {
  const utcDay = Math.floor(ms / DAY_MS);
  const offset = offsetAt(utcDay, zone);
  return offset === offsetAt(utcDay + 1, zone) ? ms + offset : readLocalMs(ms, zone);
}

/**
 * The local date and time of an instant as a number of days since 1970-01-01, with the time of day
 * as the fraction (docs/algorithms.md, "Days").
 */
export function localDay(instant: Instant, zone: string) {
  return localMs(instantMs(instant), zone) / DAY_MS;
}

/**
 * The instant, in epoch milliseconds, at which a clock in the zone shows a day number: `localDay`
 * the other way round. A time that the clocks repeat is its first, and one that they skip is the
 * moment they jump.
 */
export function instantAt(day: number, zone: string) {
  const local = Math.round(day * DAY_MS);
  // The zone's offsets on either side of any change of clocks near that time.
  const candidates = [local - DAY_MS, local + DAY_MS]
    .map((near) => local - (localMs(near, zone) - near))
    .sort((a, b) => a - b);
  const shown = candidates.find((ms) => localMs(ms, zone) === local);
  if (shown !== undefined) return shown;

  // Skipped: the clocks jump over it somewhere between the two.
  let [before = local, after = local] = candidates;
  while (after - before > 1) {
    const middle = Math.floor((before + after) / 2);
    if (localMs(middle, zone) < local) before = middle;
    else after = middle;
  }
  return after;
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
