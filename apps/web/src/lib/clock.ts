import { z } from 'zod';
import { readPreference, usePersistentState } from './storage';

/** Times of day, as Bounce writes them. Durations, such as the brew timer's, are not among them. */

export const CLOCK_KEY = 'dial-clock';

const clockPreferenceSchema = z.enum(['auto', '12', '24']);
export type ClockPreference = z.infer<typeof clockPreferenceSchema>;

/**
 * How this device writes times of day. A page cannot read the system's 12 or 24 hour switch, only
 * what the browser's language defaults to, so the choice is the user's.
 */
export const useClockPreference = () =>
  usePersistentState(CLOCK_KEY, clockPreferenceSchema, 'auto');

const storedPreference = () => readPreference(CLOCK_KEY, clockPreferenceSchema, 'auto');

/** What the preference adds to a format with an hour in it. */
function clockOptions(): Intl.DateTimeFormatOptions {
  const preference = storedPreference();
  if (preference === 'auto') return {};
  return preference === '12' ? { hour12: true } : { hourCycle: 'h23' };
}

// Making a formatter is slow, and a table of hours needs dozens of times.
const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(options: Intl.DateTimeFormatOptions, timeZone?: string) {
  // The zone is part of a formatter, and a phone can change zone while the app stays open.
  const zone = timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const key = `${storedPreference()} ${zone} ${Object.entries(options)}`;
  let found = formatters.get(key);
  if (!found) {
    found = new Intl.DateTimeFormat(undefined, { ...options, ...clockOptions(), timeZone: zone });
    formatters.set(key, found);
  }
  return found;
}

const isHour12 = () => formatter({ hour: 'numeric' }).resolvedOptions().hour12 === true;

/**
 * Whether hours run 1 to 12 with AM and PM. A component that writes times calls it to redraw when
 * the setting changes, which happens beside an open page and in other tabs.
 */
export function useHour12() {
  useClockPreference();
  return isHour12();
}

/** "8:00 AM" or "08:00", in the device's zone or in `timeZone`, such as the bar's. */
export const formatTime = (at: Date | number, timeZone?: string) =>
  formatter({ timeStyle: 'short' }, timeZone).format(at);

/** "6 PM" or "18:00", for an axis: an hour alone reads as a number on a 24-hour clock. */
export const formatHour = (at: Date | number, timeZone?: string) =>
  isHour12() ? formatter({ hour: 'numeric' }, timeZone).format(at) : formatTime(at, timeZone);

/** The same for a time of day as fields and the server have it (`HH:MM`). */
export function formatTimeOfDay(time: string) {
  const [hour = 0, minute = 0] = time.split(':').map(Number);
  return formatTime(Date.UTC(2000, 0, 1, hour, minute), 'UTC');
}

/** "Dec 3, 2026, 8:00 AM", in the device's zone. */
export const formatDateTime = (at: Date | number) =>
  formatter({
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(at);
