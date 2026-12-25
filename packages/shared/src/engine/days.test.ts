import { describe, expect, it } from 'vitest';
import { seededRandom } from '../testRandom';
import { dayNumber, daysSinceOpened, instantAt, instantMs, localDate, localDay } from './days';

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

  it('is what the calendar of the zone says, on every day clocks change and those beside it', () => {
    for (const [zone, day] of [
      [NEW_YORK, '2026-03-08'],
      [NEW_YORK, '2026-11-01'],
      ['Europe/Amsterdam', '2026-10-25'],
      ['Australia/Lord_Howe', '2026-04-04'],
      ['Pacific/Apia', '2011-12-30'],
    ] as const) {
      const clock = new Intl.DateTimeFormat('sv-SE', {
        timeZone: zone,
        dateStyle: 'short',
        timeStyle: 'medium',
      });
      const start = Date.parse(`${day}T00:00:00Z`) - 86_400_000;
      for (let minutes = 0; minutes < 3 * 1440; minutes += 15) {
        const ms = start + minutes * 60_000;
        const shown = Date.parse(`${clock.format(ms).replace(' ', 'T')}Z`) / 86_400_000;
        expect(localDay(ms, zone)).toBe(shown);
      }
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

describe('instantAt', () => {
  const at = (date: string, hours: number, zone = NEW_YORK) =>
    new Date(instantAt(dayNumber(date) + hours / 24, zone)).toISOString();

  it('is the instant a clock in the zone shows a time', () => {
    expect(at('2026-12-16', 8)).toBe('2026-12-16T13:00:00.000Z');
    expect(at('2026-07-16', 22.5)).toBe('2026-07-17T02:30:00.000Z');
    expect(at('2026-12-16', 0, 'Asia/Kathmandu')).toBe('2026-12-15T18:15:00.000Z');
  });

  it('is the first of a time that repeats, and the jump over one that is skipped', () => {
    expect(at('2026-11-01', 1.5)).toBe('2026-11-01T05:30:00.000Z');
    expect(at('2026-11-01', 2)).toBe('2026-11-01T07:00:00.000Z');
    expect(at('2026-03-08', 2.5)).toBe('2026-03-08T07:00:00.000Z');
    expect(at('2026-03-08', 3)).toBe('2026-03-08T07:00:00.000Z');
    // In Chile the clocks jump at midnight, so the day starts at 01:00.
    expect(at('2026-09-06', 0, 'America/Santiago')).toBe('2026-09-06T04:00:00.000Z');
  });

  it('undoes localDay, in any zone and season', () => {
    const random = seededRandom(3);
    const zones = [
      NEW_YORK,
      'America/St_Johns',
      'America/Nuuk',
      'America/Santiago',
      'Australia/Lord_Howe',
      'Pacific/Kiritimati',
      'UTC',
    ];
    for (let run = 0; run < 3000; run += 1) {
      const zone = random.pick(zones);
      const instant = Date.UTC(2026, 0, 1) + random.int(0, 2 * 365 * 86_400) * 1000;
      const day = localDay(instant, zone);
      const back = instantAt(day, zone);
      expect(localDay(back, zone)).toBe(day);
      // Only a time that repeats has a second instant, and this is the later one.
      expect([0, 1_800_000, 3_600_000]).toContain(instant - back);
    }
  });
});
