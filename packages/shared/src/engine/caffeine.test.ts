import { describe, expect, it } from 'vitest';
import type { Archetype, CaffeineClass } from '../lists';
import { seededRandom, seedParts } from '../testRandom';
import {
  activeMg,
  bedtimeProjection,
  type CaffeineIntake,
  caffeineCurve,
  caffeineDay,
  estimateCaffeine,
  nextBedtime,
} from './caffeine';

const NEW_YORK = 'America/New_York';
const HOUR = 3_600_000;

const drink = (
  consumedAt: CaffeineIntake['consumedAt'],
  caffeineMg: number,
  servings = 1,
  deletedAt: string | null = null,
): CaffeineIntake => ({ consumedAt, caffeineMg, servings, deletedAt });
/** An instant on 2026-12-16 in New York. */
const at = (time: string) => `2026-12-16T${time}:00.000-05:00`;
const iso = (ms: number) => new Date(ms).toISOString();

const entries = [drink(at('08:00'), 188), drink(at('13:00'), 202, 0.5)];
const outlook = { entries, zone: NEW_YORK, bedtime: '22:30', halfLifeHours: 5 };

describe('estimateCaffeine', () => {
  const estimate = (
    doseGrams: number,
    caffeineClass: CaffeineClass,
    archetype: Archetype,
    extractionFactorOverride: number | null = null,
    customCaffeineFraction: number | null = null,
  ) =>
    estimateCaffeine({
      doseGrams,
      coffee: { caffeineClass, customCaffeineFraction },
      brewer: { archetype, extractionFactorOverride },
    });

  it.each([
    [18, 'arabica', 'espresso', null, 188],
    [18, 'robusta', 'espresso', null, 348],
    [18, 'half_caf', 'espresso', null, 101],
    [18, 'decaf', 'espresso', null, 14],
    [15, 'arabica', 'pour_over', null, 202],
    [15, 'arabica', 'immersion', 0.8, 179],
  ] as const)('gives %d g of %s as %s', (dose, coffee, archetype, factor, mg) => {
    expect(estimate(dose, coffee, archetype, factor)).toBe(mg);
  });

  it("uses a custom coffee's own fraction, and has a factor for every archetype", () => {
    expect(estimate(20, 'custom', 'espresso', null, 0.01)).toBe(161);
    expect(estimate(20, 'custom', 'espresso', null, 0)).toBe(0);
    expect(estimate(18, 'custom', 'espresso', null, null)).toBe(188);
    expect(estimate(20, 'arabica', 'stovetop')).toBe(239);
    expect(estimate(20, 'arabica', 'custom')).toBe(239);
    expect(estimate(20, 'arabica', 'immersion')).toBe(269);
  });
});

describe('activeMg', () => {
  it.each([
    ['08:00', 188],
    ['13:00', 195],
    ['15:00', 147.7778],
    ['22:30', 52.2487],
  ])('gives the worked example at %s', (time, mg) => {
    expect(activeMg(entries, at(time), 5)).toBeCloseTo(mg, 1);
  });

  it('counts nothing before a drink, all of it at once, and nothing from 48 hours on', () => {
    const one = [drink(at('08:00'), 100)];
    const start = Date.parse(at('08:00'));
    expect(activeMg(one, start - 1, 24)).toBe(0);
    expect(activeMg(one, start, 24)).toBe(100);
    expect(activeMg(one, start + 48 * HOUR - 1, 24)).toBeCloseTo(25, 4);
    expect(activeMg(one, start + 48 * HOUR, 24)).toBe(0);
  });

  it('leaves out deleted drinks and those nobody drank', () => {
    const none = [drink(at('08:00'), 188, 1, at('08:01')), drink(at('08:00'), 188, 0)];
    expect(activeMg(none, at('09:00'), 5)).toBe(0);
  });

  it.each(seedParts(5, 5))('is never negative, and only falls between drinks (seed %d)', (seed) => {
    const random = seededRandom(seed);
    for (let run = 0; run < 60; run += 1) {
      const some = Array.from({ length: random.int(0, 8) }, () =>
        drink(random.int(0, 72) * HOUR, random.int(0, 400), random.int(0, 8) / 4),
      );
      const halfLife = random.int(10, 240) / 10;
      let before = activeMg(some, 0, halfLife);
      for (let hour = 1; hour <= 130; hour += 1) {
        const now = activeMg(some, hour * HOUR, halfLife);
        expect(now).toBeGreaterThanOrEqual(0);
        const drunk = some
          .filter(({ consumedAt }) => consumedAt === hour * HOUR)
          .reduce((sum, { caffeineMg, servings }) => sum + caffeineMg * servings, 0);
        expect(now).toBeLessThanOrEqual(before + drunk + 1e-9);
        before = now;
      }
      expect(before).toBe(0);
    }
  });
});

describe('nextBedtime', () => {
  const next = (now: string, bedtime: string, zone = NEW_YORK) =>
    iso(nextBedtime(now, bedtime, zone));

  it('is today until it has passed, and tomorrow after', () => {
    expect(next(at('08:00'), '22:30')).toBe('2026-12-17T03:30:00.000Z');
    expect(next(at('22:30'), '22:30')).toBe('2026-12-17T03:30:00.000Z');
    expect(next(at('22:31'), '22:30')).toBe('2026-12-18T03:30:00.000Z');
    expect(next(at('23:30'), '00:15')).toBe('2026-12-17T05:15:00.000Z');
  });

  it('is the first of an hour that repeats, and only once that night', () => {
    expect(next('2026-11-01T04:00:00.000Z', '01:30')).toBe('2026-11-01T05:30:00.000Z');
    // 01:45 the first time, and 01:15 the second: both after bedtime.
    expect(next('2026-11-01T05:45:00.000Z', '01:30')).toBe('2026-11-02T06:30:00.000Z');
    expect(next('2026-11-01T06:15:00.000Z', '01:30')).toBe('2026-11-02T06:30:00.000Z');
  });

  it('is when the clocks jump, in an hour they skip', () => {
    expect(next('2026-03-08T06:00:00.000Z', '02:30')).toBe('2026-03-08T07:00:00.000Z');
    expect(next('2026-03-08T07:30:00.000Z', '02:30')).toBe('2026-03-09T06:30:00.000Z');
    // In Greenland the last hour of a Saturday is skipped, so bedtime is midnight.
    expect(next('2026-03-28T20:00:00.000Z', '23:30', 'America/Nuuk')).toBe(
      '2026-03-29T01:00:00.000Z',
    );
  });
});

describe('bedtimeProjection', () => {
  const project = (now: string, cutoffMg = 50) => bedtimeProjection({ ...outlook, now, cutoffMg });

  it('is over above the cutoff', () => {
    const { at: bedtime, mg, over } = project(at('15:00'));
    expect(iso(bedtime)).toBe('2026-12-17T03:30:00.000Z');
    expect(mg).toBeCloseTo(52.2487, 2);
    expect(over).toBe(true);
    expect(project(at('15:00'), 53).over).toBe(false);
    const exact = { ...outlook, entries: [drink(at('17:30'), 100)], now: at('18:00') };
    expect(bedtimeProjection({ ...exact, cutoffMg: 50 })).toMatchObject({ mg: 50, over: false });
  });

  it('counts only what has been drunk by now', () => {
    expect(project(at('12:00')).mg).toBeCloseTo(25.1868, 2);
  });
});

describe('caffeineDay', () => {
  const day = (mg: number, limit = 400) =>
    caffeineDay([drink(at('08:00'), mg)], '2026-12-16', NEW_YORK, limit);

  it.each([
    [319, 'under', 81, 0],
    [320, 'near', 80, 0],
    [400, 'near', 0, 0],
    [400.5, 'over', 0, 0.5],
  ])('judges %d mg of 400 as %s', (mg, state, remainingMg, overMg) => {
    expect(day(mg)).toEqual({ totalMg: mg, state, remainingMg, overMg });
  });

  it('is under with nothing drunk, also with a limit of 0', () => {
    expect(day(0, 0)).toMatchObject({ state: 'under', remainingMg: 0 });
    expect(day(1, 0).state).toBe('over');
  });

  it('adds up servings without floating-point noise', () => {
    const thirds = [1, 2, 3].map(() => drink(at('08:00'), 100, 1.1));
    expect(caffeineDay(thirds, '2026-12-16', NEW_YORK, 330).state).toBe('near');
  });

  it.each([
    ['2026-12-16', '2026-12-16T05:00:00.000Z', '2026-12-17T05:00:00.000Z'],
    ['2026-03-08', '2026-03-08T05:00:00.000Z', '2026-03-09T04:00:00.000Z'],
    ['2026-11-01', '2026-11-01T04:00:00.000Z', '2026-11-02T05:00:00.000Z'],
  ])('runs from midnight to midnight in the zone on %s', (date, start, end) => {
    const total = (ms: number) => caffeineDay([drink(ms, 10)], date, NEW_YORK, 400).totalMg;
    expect(total(Date.parse(start) - 1)).toBe(0);
    expect(total(Date.parse(start))).toBe(10);
    expect(total(Date.parse(end) - 1)).toBe(10);
    expect(total(Date.parse(end))).toBe(0);
  });

  it('leaves out deleted drinks', () => {
    const undone = [drink(at('08:00'), 188, 1, at('08:01'))];
    expect(caffeineDay(undone, '2026-12-16', NEW_YORK, 400).totalMg).toBe(0);
  });
});

describe('caffeineCurve', () => {
  const curve = caffeineCurve({ ...outlook, now: at('15:00') });

  it('runs from midnight to 2 hours after bedtime, every 15 minutes', () => {
    expect(iso(curve.points[0]!.at)).toBe('2026-12-16T05:00:00.000Z');
    expect(iso(curve.points.at(-1)!.at)).toBe('2026-12-17T05:30:00.000Z');
    const times = [...new Set(curve.points.map((point) => point.at))];
    expect(times).toHaveLength(24.5 * 4 + 1);
    expect(times.every((time, i) => i === 0 || time - times[i - 1]! === HOUR / 4)).toBe(true);
  });

  it('rises upright at each drink', () => {
    const lunch = curve.points.filter((point) => point.at === Date.parse(at('13:00')));
    expect(lunch.map(({ mg }) => mg)).toEqual([expect.closeTo(94, 4), expect.closeTo(195, 4)]);
    expect(curve.points[0]!.mg).toBe(0);
  });

  it('gives now and bedtime, as points of the line too', () => {
    expect(curve.now.mg).toBeCloseTo(147.7778, 1);
    expect(curve.bedtime.mg).toBeCloseTo(52.2487, 2);
    expect(curve.points).toContainEqual(curve.now);
    expect(curve.points).toContainEqual(curve.bedtime);
    const odd = caffeineCurve({ ...outlook, now: at('15:07'), bedtime: '22:37' });
    expect(odd.points).toContainEqual(odd.now);
    expect(odd.points).toContainEqual(odd.bedtime);
    const times = odd.points.map((point) => point.at);
    expect(times).toEqual(times.toSorted((a, b) => a - b));
  });

  it('starts with what is left from the days before, and leaves out what is not drunk yet', () => {
    const before = [drink('2026-12-16T03:00:00.000Z', 200), drink(at('20:00'), 300)];
    const { points, bedtime } = caffeineCurve({ ...outlook, entries: before, now: at('15:00') });
    expect(points[0]!.mg).toBeCloseTo(200 * 0.5 ** (2 / 5), 6);
    expect(bedtime.mg).toBeCloseTo(200 * 0.5 ** (24.5 / 5), 6);
  });

  it('covers a day of 23 or 25 hours', () => {
    const hours = (now: string) => {
      const { points } = caffeineCurve({ ...outlook, entries: [], now });
      return (points.at(-1)!.at - points[0]!.at) / HOUR;
    };
    expect(hours('2026-03-08T16:00:00.000Z')).toBe(23.5);
    expect(hours('2026-11-01T17:00:00.000Z')).toBe(25.5);
  });
});
