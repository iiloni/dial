import type { BagStatus, CaffeineClass, Coffee, Process, RoastLevel } from '@dial/shared';
import { dayNumber, type Instant, localDate } from '@dial/shared/engine/days';
import { PEAK_DAYS } from '@dial/shared/engine/defaults';
import { fix6, roundTo } from '@dial/shared/engine/rounding';

/** The words and numbers of the cellar, the same wherever a bag or a coffee shows. */

/**
 * How a bag's status reads. "Resting" is left to the freshness badge, where it is about the age of
 * the beans: the status of that name means that nobody has opened the bag.
 */
export const STATUS_NAMES: Record<BagStatus, string> = {
  active: 'Open',
  resting: 'Unopened',
  frozen: 'Frozen',
  finished: 'Finished',
};

export const ROAST_LEVEL_NAMES: Record<RoastLevel, string> = {
  light: 'Light',
  medium_light: 'Medium-light',
  medium: 'Medium',
  medium_dark: 'Medium-dark',
  dark: 'Dark',
};

export const PROCESS_NAMES: Record<Process, string> = {
  washed: 'Washed',
  natural: 'Natural',
  honey: 'Honey',
  anaerobic: 'Anaerobic',
  wet_hulled: 'Wet-hulled',
  other: 'Other',
};

export const CAFFEINE_CLASS_NAMES: Record<CaffeineClass, string> = {
  arabica: 'Arabica',
  robusta: 'Robusta',
  half_caf: 'Half-caf',
  decaf: 'Decaf',
  custom: 'Custom',
};

const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });

/** "142 g", "180.5 g", "1,000 g". */
export const gramsText = (grams: number) => `${number.format(grams)} g`;

/** Where the beans are: "150 g + 100 g frozen", or "250 g frozen" with none on the counter. */
export function beansText(counter: number, frozen: number) {
  if (frozen <= 0) return gramsText(counter);
  return `${counter > 0 ? `${gramsText(counter)} + ` : ''}${gramsText(frozen)} frozen`;
}

export const plural = (count: number, one: string, many = `${one}s`) =>
  `${number.format(count)} ${count === 1 ? one : many}`;

/** What a question about deleting a bag or a brewer adds, with a space after it. */
export const trashedWithText = (brews: number) =>
  brews === 0 ? '' : `${plural(brews, 'deleted brew')} in the Trash will go with it. `;

const oneDecimal = new Intl.NumberFormat(undefined, {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
/** An age where there is room for detail: "17.7 days". */
export const daysText = (days: number) => `${oneDecimal.format(roundTo(fix6(days), 1))} days`;

// Dates have no zone of their own, so they are written as they are, in UTC.
const dateFormat = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(undefined, { calendar: 'gregory', timeZone: 'UTC', ...options });
const thisYear = dateFormat({ month: 'short', day: 'numeric' });
const anyYear = dateFormat({ month: 'short', day: 'numeric', year: 'numeric' });

/** "Dec 1", with the year where that is not this one. */
export function dateText(date: string, today: string) {
  const format = date.slice(0, 4) === today.slice(0, 4) ? thisYear : anyYear;
  return format.format(new Date(`${date}T00:00:00Z`));
}

/** The date an instant had in the bar's zone. */
export const instantText = (instant: Instant, zone: string, today: string) =>
  dateText(localDate(instant, zone), today);

/** "Today", "Yesterday", "24 days ago". */
export function agoText(date: string, today: string) {
  const days = dayNumber(today) - dayNumber(date);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return days > 0 ? `${number.format(days)} days ago` : `In ${plural(-days, 'day')}`;
}

/** The days a coffee is at its peak, and whether they are its own or its roast level's. */
export function peakDays({ roastLevel, peakStartDays, peakEndDays }: Coffee) {
  const usual = PEAK_DAYS[roastLevel ?? 'medium'];
  return {
    start: peakStartDays ?? usual.start,
    end: peakEndDays ?? usual.end,
    own: peakStartDays !== null,
  };
}

/** A coffee's name with its roaster, for where both have to fit in one line. */
export const coffeeLine = ({ roaster, roastLevel }: Pick<Coffee, 'roaster' | 'roastLevel'>) =>
  [roaster, roastLevel && `${ROAST_LEVEL_NAMES[roastLevel]} roast`].filter(Boolean).join(' · ');
