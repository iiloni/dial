import { describe, expect, it } from 'vitest';
import { dayNumber, daysSinceOpened, instantMs, localDate, localDay } from './days';

const NEW_YORK = 'America/New_York';

describe('localDay', () => {
  it('is the date in the zone, with the time of day as a fraction', () => {
    const date = dayNumber('2026-12-16');
    expect(localDay('2026-12-16T13:00:00.000Z', NEW_YORK)).toBeCloseTo(date + 0.3333, 4);
    expect(localDay('2026-12-16T05:00:00.000Z', NEW_YORK)).toBe(date);
    expect(localDay('2026-12-16T04:59:59.999Z', NEW_YORK)).toBeLessThan(date);
    expect(localDay('2026-12-16T00:00:00.500Z', 'UTC')).toBeCloseTo(date + 0.5 / 86_400, 10);
  });

  it.each([
    ['back', '2026-10-25', '2026-11-08T05:30:00.000Z'],
    ['forward', '2026-03-01', '2026-03-15T04:30:00.000Z'],
  ])('is not moved by clocks that went %s in between', (_, roasted, at) => {
    expect(localDay(at, NEW_YORK) - dayNumber(roasted)).toBeCloseTo(14.0208, 4);
  });

  it('goes back with the clocks, by the hour that repeats', () => {
    const first = localDay('2026-11-01T05:59:00.000Z', NEW_YORK);
    const second = localDay('2026-11-01T06:00:00.000Z', NEW_YORK);
    expect(first - second).toBeCloseTo(59 / 1440, 8);
  });

  it('reads zones that are not whole hours from UTC, and any form of an instant', () => {
    const text = '2026-12-16T00:00:00.000Z';
    const kathmandu = dayNumber('2026-12-16') + (5 * 60 + 45) / 1440;
    for (const instant of [text, new Date(text), Date.parse(text)]) {
      expect(localDay(instant, 'Asia/Kathmandu')).toBeCloseTo(kathmandu, 10);
    }
  });

  it('refuses what is not an instant or a date', () => {
    expect(() => instantMs('soon')).toThrow(RangeError);
    expect(() => dayNumber('2026-13-01')).toThrow(RangeError);
  });
});

it('gives the calendar date in the zone', () => {
  expect(localDate('2026-12-16T04:59:59.999Z', NEW_YORK)).toBe('2026-12-15');
  expect(localDate('2026-12-16T05:00:00.000Z', NEW_YORK)).toBe('2026-12-16');
  expect(localDate('2026-12-16T12:00:00.000Z', 'Pacific/Kiritimati')).toBe('2026-12-17');
});

describe('daysSinceOpened', () => {
  it('counts dates, not hours', () => {
    const since = (at: string) => daysSinceOpened('2026-12-10', at, NEW_YORK);
    expect(since('2026-12-11T04:59:00.000Z')).toBe(0);
    expect(since('2026-12-11T05:00:00.000Z')).toBe(1);
    expect(since('2026-12-15T17:00:00.000Z')).toBe(5);
  });

  it('is never negative, and null for a bag that is not open', () => {
    expect(daysSinceOpened('2026-12-10', '2026-12-01T12:00:00.000Z', NEW_YORK)).toBe(0);
    expect(daysSinceOpened(null, '2026-12-01T12:00:00.000Z', NEW_YORK)).toBeNull();
  });
});
