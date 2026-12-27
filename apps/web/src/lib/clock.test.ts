import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CLOCK_KEY,
  formatDateTime,
  formatHour,
  formatTime,
  formatTimeOfDay,
  useHour12,
} from './clock';
import { removePreference, writePreference } from './storage';

// Some engines put a narrow space before PM.
const plain = (text: string) => text.replace(/\s/g, ' ');
const evening = Date.parse('2026-12-03T18:05:00.000Z');
const midnight = Date.parse('2026-12-03T00:00:00.000Z');

afterEach(() => {
  removePreference(CLOCK_KEY);
  vi.restoreAllMocks();
});

it('writes 12-hour times when that is chosen, in any zone', () => {
  writePreference(CLOCK_KEY, '12');
  expect(plain(formatTime(evening, 'UTC'))).toBe('6:05 PM');
  expect(plain(formatTime(evening, 'Asia/Kathmandu'))).toBe('11:50 PM');
  expect(plain(formatTime(midnight, 'UTC'))).toBe('12:00 AM');
  expect(plain(formatHour(evening, 'UTC'))).toBe('6 PM');
  expect(plain(formatTimeOfDay('03:30'))).toBe('3:30 AM');
  expect(plain(formatDateTime(evening))).toMatch(/ [AP]M$/);
});

it('writes 24-hour times when that is chosen, and midnight as 00:00', () => {
  writePreference(CLOCK_KEY, '24');
  expect(formatTime(evening, 'UTC')).toBe('18:05');
  expect(formatTime(midnight, 'UTC')).toBe('00:00');
  // An hour alone would read as any number.
  expect(formatHour(midnight, 'UTC')).toBe('00:00');
  expect(formatTimeOfDay('03:30')).toBe('03:30');
  expect(plain(formatDateTime(evening))).not.toMatch(/[AP]M/);
});

describe('Automatic', () => {
  it('is what the language does', () => {
    const own = new Intl.DateTimeFormat(undefined, { timeStyle: 'short', timeZone: 'UTC' });
    expect(formatTime(evening, 'UTC')).toBe(own.format(evening));
  });

  it('is what an unknown stored value reads as', () => {
    const own = formatTime(evening, 'UTC');
    writePreference(CLOCK_KEY, '13');
    expect(formatTime(evening, 'UTC')).toBe(own);
  });
});

it('redraws what writes times when the setting changes', () => {
  writePreference(CLOCK_KEY, '24');
  const { result } = renderHook(() => ({ is12: useHour12(), text: formatTime(evening, 'UTC') }));
  expect(result.current).toEqual({ is12: false, text: '18:05' });
  act(() => writePreference(CLOCK_KEY, '12'));
  expect(result.current.is12).toBe(true);
  expect(plain(result.current.text)).toBe('6:05 PM');
});
