import { dayNumber, type Instant, instantMs, localDate, localDay } from '@dial/shared/engine/days';
import { roundTo } from '@dial/shared/engine/rounding';
import { formatHour, formatTime } from './clock';

/** The words and numbers of caffeine, the same on the Bar and in Insights. */

const whole = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });

/** "188 mg", in whole ones. */
export const mgText = (mg: number) => `${whole.format(roundTo(mg, 0))} mg`;

/** "10:30 PM", by the bar's clock. What shows one calls `useHour12` (`lib/clock.ts`). */
export const timeText = (at: Instant, zone: string) => formatTime(instantMs(at), zone);

/** "6 PM", for an axis. */
export const hourText = (at: Instant, zone: string) => formatHour(instantMs(at), zone);

const weekdayText = (at: Instant, zone: string) =>
  new Intl.DateTimeFormat(undefined, { weekday: 'long', timeZone: zone }).format(instantMs(at));

/** A time of today, or of a later day, which is said: "12:00 AM tomorrow", "12:30 AM Friday". */
export function dayTimeText(at: Instant, zone: string, today: string) {
  const days = dayNumber(localDate(at, zone)) - dayNumber(today);
  if (days <= 0) return timeText(at, zone);
  const day = days === 1 ? 'tomorrow' : weekdayText(at, zone);
  return `${timeText(at, zone)} ${day}`;
}

/** Until this hour a night still counts as the evening before. */
const NIGHT_ENDS = 4 / 24;

/** The next bedtime: "10:30 PM", also "12:30 AM" for tonight's, and "10:30 PM tomorrow". */
export function bedtimeText(at: Instant, zone: string, today: string) {
  const day = localDay(at, zone);
  return day - Math.floor(day) < NIGHT_ENDS ? timeText(at, zone) : dayTimeText(at, zone, today);
}

/** What was drunk of a brew, or how many of a drink. Null for one, which goes without saying. */
export function servingsText({
  source,
  servings,
  caffeineMg,
}: {
  source: 'brew' | 'preset' | 'custom';
  servings: number;
  caffeineMg: number;
}) {
  if (servings === 1) return null;
  if (servings === 0) return 'Not for me';
  if (servings === 0.5 && source === 'brew') return `Half of ${mgText(caffeineMg)}`;
  return `${decimal.format(servings)} × ${mgText(caffeineMg)}`;
}
