import type { CaffeineEntry } from '@dial/shared';
import { caffeineCurve } from '@dial/shared/engine/caffeine';
import { describe, expect, it } from 'vitest';
import { bedtimeText, dayTimeText, servingsText, timeText } from './caffeineText';
import {
  drinkDays,
  hourRows,
  hourTicks,
  instantOf,
  isFlat,
  localTime,
  nearestPoint,
} from './caffeineView';

const NEW_YORK = 'America/New_York';

const entry = (consumedAt: string, values: Partial<CaffeineEntry> = {}): CaffeineEntry => ({
  id: consumedAt,
  userId: 'ada',
  source: 'preset',
  brewLogId: null,
  consumedAt,
  label: 'Tea',
  caffeineMg: 100,
  servings: 1,
  deletedAt: null,
  createdAt: consumedAt,
  updatedAt: consumedAt,
  ...values,
});
const curveOf = (now: string, entries: CaffeineEntry[] = [], bedtime = '22:30') =>
  caffeineCurve({ entries, now, zone: NEW_YORK, bedtime, halfLifeHours: 5 });
// Some engines put a narrow space before PM.
const plain = (text: string) => text.replace(/\s/g, ' ');
const times = (instants: number[]) => instants.map((at) => plain(timeText(at, NEW_YORK)));

describe('drinkDays', () => {
  it('puts a drink just before midnight on its own day in the zone', () => {
    const { days } = drinkDays(
      [
        entry('2026-12-17T05:00:00.000Z'),
        entry('2026-12-17T04:59:59.999Z'),
        entry('2026-12-16T13:00:00.000Z', { deletedAt: '2026-12-16T13:01:00.000Z' }),
        entry('2026-12-16T05:00:00.000Z'),
      ],
      NEW_YORK,
      7,
    );
    expect(days.map(({ date, entries }) => [date, entries.length])).toEqual([
      ['2026-12-17', 1],
      ['2026-12-16', 2],
    ]);
  });

  it('stops after the days asked for, and says whether there are more', () => {
    const entries = [3, 2, 1].map((day) => entry(`2026-12-0${day}T15:00:00.000Z`));
    expect(drinkDays(entries, NEW_YORK, 2)).toMatchObject({
      days: [{ date: '2026-12-03' }, { date: '2026-12-02' }],
      hasMore: true,
    });
    expect(drinkDays(entries, NEW_YORK, 3).hasMore).toBe(false);
    const deleted = entry('2026-12-01T15:00:00.000Z', { deletedAt: '2026-12-02T15:00:00.000Z' });
    expect(drinkDays([...entries.slice(0, 2), deleted], NEW_YORK, 2).hasMore).toBe(false);
  });
});

describe('the hours of the curve', () => {
  it('has each hour once, with now and bedtime where they fall', () => {
    const curve = curveOf('2026-12-16T20:07:00.000Z', [entry('2026-12-16T13:00:00.000Z')]);
    const rows = hourRows(curve);
    expect(rows).toHaveLength(25 + 2);
    expect(rows.map(({ at }) => at)).toEqual(rows.map(({ at }) => at).toSorted((a, b) => a - b));
    expect(rows.filter(({ is }) => is !== 'hour')).toEqual([
      { ...curve.now, is: 'now' },
      { ...curve.bedtime, is: 'bedtime' },
    ]);
    // At the hour of the drink, with the drink.
    expect(rows.find(({ at }) => at === Date.parse('2026-12-16T13:00:00.000Z'))?.mg).toBe(100);
  });

  it('does not say now or bedtime twice when they are on the hour', () => {
    const rows = hourRows(curveOf('2026-12-16T20:00:00.000Z', [], '23:00'));
    expect(new Set(rows.map(({ at }) => at)).size).toBe(rows.length);
  });

  it('has the hours there are on days the clocks change', () => {
    const early = (now: string) =>
      times(
        hourRows(curveOf(now))
          .filter(({ is }) => is === 'hour')
          .slice(0, 4)
          .map(({ at }) => at),
      );
    expect(early('2026-03-08T16:00:00.000Z')).toEqual([
      '12:00 AM',
      '1:00 AM',
      '3:00 AM',
      '4:00 AM',
    ]);
    expect(early('2026-11-01T17:00:00.000Z')).toEqual([
      '12:00 AM',
      '1:00 AM',
      '1:00 AM',
      '2:00 AM',
    ]);
  });
});

describe('hourTicks', () => {
  const ticksOn = (now: string, count: number, bedtime?: string) => {
    const { points } = curveOf(now, [], bedtime);
    return times(hourTicks(points[0]?.at ?? 0, points.at(-1)?.at ?? 0, NEW_YORK, count));
  };
  it('names as many hours as there is room for', () => {
    const day = '2026-12-16T20:00:00.000Z';
    expect(ticksOn(day, 6)).toEqual(['12:00 AM', '6:00 AM', '12:00 PM', '6:00 PM', '12:00 AM']);
    expect(ticksOn(day, 3)).toEqual(['12:00 AM', '12:00 PM', '12:00 AM']);
    expect(ticksOn(day, 12)).toHaveLength(9);
  });
  it('keeps to the clock on days it changes', () => {
    const usual = ['12:00 AM', '6:00 AM', '12:00 PM', '6:00 PM', '12:00 AM'];
    expect(ticksOn('2026-03-08T16:00:00.000Z', 6)).toEqual(usual);
    expect(ticksOn('2026-11-01T17:00:00.000Z', 6)).toEqual(usual);
  });
  it('spaces them out once bedtime has passed and the curve takes two days', () => {
    expect(ticksOn('2026-12-17T04:00:00.000Z', 6)).toHaveLength(5);
  });
});

it('finds the point nearest to a time, after the drink where there are two', () => {
  const curve = curveOf('2026-12-16T20:00:00.000Z', [entry('2026-12-16T13:00:00.000Z')]);
  const drink = Date.parse('2026-12-16T13:00:00.000Z');
  expect(nearestPoint(curve, drink + 60_000)).toEqual({ at: drink, mg: 100 });
  expect(nearestPoint(curve, 0)).toBe(curve.points[0]);
});

it('is flat with nothing drunk, and with only a trace left', () => {
  const now = '2026-12-16T20:00:00.000Z';
  expect(isFlat(curveOf(now))).toBe(true);
  expect(isFlat(curveOf(now, [entry('2026-12-14T21:00:00.000Z', { caffeineMg: 10 })]))).toBe(true);
  expect(isFlat(curveOf(now, [entry('2026-12-16T04:00:00.000Z')]))).toBe(false);
});

describe('times', () => {
  it('goes to the fields and back, also around a change of clocks', () => {
    for (const at of [
      '2026-12-17T04:59:00.000Z',
      '2026-12-17T05:00:00.000Z',
      '2026-03-08T07:00:00.000Z',
      '2026-11-01T05:30:00.000Z',
      '2026-07-01T16:41:00.000Z',
    ])
      expect(new Date(instantOf(localTime(at, NEW_YORK), NEW_YORK)).toISOString()).toBe(at);
    expect(localTime('2026-12-17T04:59:59.000Z', NEW_YORK)).toEqual({
      date: '2026-12-16',
      time: '23:59',
    });
    // Skipped: the moment the clocks jump.
    expect(instantOf({ date: '2026-03-08', time: '02:30' }, NEW_YORK)).toBe(
      Date.parse('2026-03-08T07:00:00.000Z'),
    );
  });

  it('says which day a bedtime is on where that is not clear', () => {
    const said = (at: string) => plain(bedtimeText(at, NEW_YORK, '2026-12-16'));
    expect(said('2026-12-17T03:30:00.000Z')).toBe('10:30 PM');
    expect(said('2026-12-17T05:30:00.000Z')).toBe('12:30 AM');
    expect(said('2026-12-18T03:30:00.000Z')).toBe('10:30 PM tomorrow');
    expect(plain(dayTimeText('2026-12-18T05:30:00.000Z', NEW_YORK, '2026-12-16'))).toBe(
      '12:30 AM Friday',
    );
    expect(plain(dayTimeText('2026-12-17T05:30:00.000Z', NEW_YORK, '2026-12-16'))).toBe(
      '12:30 AM tomorrow',
    );
  });
});

it('says how much was drunk only when that is not one', () => {
  const said = (servings: number, source: CaffeineEntry['source'] = 'preset') =>
    servingsText({ source, servings, caffeineMg: 202 });
  expect(said(1)).toBeNull();
  expect(said(2)).toBe('2 × 202 mg');
  expect(said(0.5, 'brew')).toBe('Half of 202 mg');
  expect(said(0.25, 'brew')).toBe('0.25 × 202 mg');
  expect(said(0, 'brew')).toBe('Not for me');
});
