import { describe, expect, it } from 'vitest';
import { seededRandom } from '../testRandom';
import {
  type AgedPortion,
  beanAge,
  brewLot,
  effectiveAge,
  firstOpenPortion,
  shownLot,
} from './age';
import { dayNumber, localDay } from './days';

const zone = 'America/New_York';
const roastDate = '2026-11-01';
/** A local time in New York, in winter. */
const local = (date: string, time = '00:00') => `${date}T${time}:00.000-05:00`;

function portion(
  id: string,
  frozen: string,
  thawed: string | null = null,
  thawShare: number | null = thawed === null ? null : 1,
): AgedPortion {
  return {
    id,
    frozenAt: local(frozen),
    thawedAt: thawed === null ? null : local(thawed),
    thawShare,
  };
}

const ageOf = (portions: AgedPortion[], at: string, lot = 'counter') =>
  beanAge({ roastDate, portions, at, zone, lot });

describe('effective age: the worked examples', () => {
  it('A: the whole bag', () => {
    const portions = [portion('p', '2026-11-11', '2026-12-11')];
    const early = ageOf(portions, local('2026-11-08', '08:00'));
    expect(early?.effective).toBeCloseTo(7.3333, 4);
    expect(early?.frozen).toBe(0);

    const inside = ageOf(portions, local('2026-11-21'), 'p');
    expect(inside).toMatchObject({ elapsed: 20, frozen: 10 });
    expect(inside?.effective).toBeCloseTo(10.8, 4);

    const after = ageOf(portions, local('2026-12-16', '08:00'));
    expect(after?.elapsed).toBeCloseTo(45.3333, 4);
    expect(after?.frozen).toBe(30);
    expect(after?.effective).toBeCloseTo(17.7333, 4);
  });

  it('B: part of a bag', () => {
    const open = [portion('p', '2026-11-11')];
    const at = local('2026-12-01');
    expect(ageOf(open, at)).toMatchObject({ frozen: 0, effective: 30 });
    expect(ageOf(open, at, 'p')?.frozen).toBe(20);
    expect(ageOf(open, at, 'p')?.effective).toBeCloseTo(11.6, 4);

    const thawed = [portion('p', '2026-11-11', '2026-12-01', 0.8)];
    expect(ageOf(thawed, at)?.frozen).toBeCloseTo(16, 4);
    expect(ageOf(thawed, at)?.effective).toBeCloseTo(15.28, 4);
    expect(ageOf(thawed, local('2026-12-05'))?.effective).toBeCloseTo(19.28, 4);
  });

  it('C: frozen again', () => {
    const portions = [
      portion('p', '2026-11-11', '2026-12-01', 0.8),
      portion('q', '2026-12-05', '2026-12-15'),
    ];
    const age = ageOf(portions, local('2026-12-15'));
    expect(age?.frozen).toBeCloseTo(26, 4);
    expect(age?.effective).toBeCloseTo(20.08, 4);
  });

  it('D: two portions of one freeze', () => {
    const portions = [
      portion('p', '2026-11-11', '2026-12-01', 1),
      portion('q', '2026-11-11', '2026-12-11', 0.5),
    ];
    const age = ageOf(portions, local('2026-12-11'));
    expect(age?.frozen).toBeCloseTo(25, 4);
    expect(age?.effective).toBeCloseTo(17, 4);
    expect(ageOf(portions.toReversed(), local('2026-12-11'))).toEqual(age);
  });
});

describe('effective age: edges', () => {
  it('is null without a roast date, frozen or not', () => {
    const input = { roastDate: null, at: local('2026-12-01'), zone };
    const portions = [portion('p', '2026-11-11')];
    expect(effectiveAge({ ...input, portions: [], lot: 'counter' })).toBeNull();
    expect(effectiveAge({ ...input, portions, lot: 'p' })).toBeNull();
  });

  it('is 0 before the roast date', () => {
    expect(ageOf([], local('2026-10-20'))?.effective).toBe(0);
    expect(ageOf([portion('p', '2026-10-10')], local('2026-10-20'), 'p')?.effective).toBe(0);
  });

  it('is not moved by a change of the clocks', () => {
    const at = (date: string, instant: string) =>
      effectiveAge({ roastDate: date, portions: [], at: instant, zone, lot: 'counter' });
    expect(at('2026-10-25', '2026-11-08T00:30:00.000-05:00')).toBeCloseTo(14.0208, 4);
    expect(at('2026-03-01', '2026-03-15T00:30:00.000-04:00')).toBeCloseTo(14.0208, 4);
  });

  it('counts frozen days in local time too', () => {
    const across = {
      ...portion('p', '2026-11-11'),
      frozenAt: '2026-10-26T00:00:00.000-04:00',
      thawedAt: '2026-11-05T00:00:00.000-05:00',
      thawShare: 1,
    };
    const age = beanAge({
      roastDate: '2026-10-20',
      portions: [across],
      at: local('2026-11-05'),
      zone,
      lot: 'counter',
    });
    expect(age).toMatchObject({ elapsed: 16, frozen: 10 });
  });

  it('starts the freeze of a portion at the roast when it is dated before it', () => {
    const open = [portion('p', '2026-10-20')];
    expect(ageOf(open, local('2026-11-11'), 'p')).toMatchObject({ elapsed: 10, frozen: 10 });
    const thawedBefore = [portion('p', '2026-10-20', '2026-10-25')];
    expect(ageOf(thawedBefore, local('2026-11-11'))).toMatchObject({ elapsed: 10, frozen: 0 });
  });

  it('ignores what happened after the instant', () => {
    const portions = [portion('p', '2026-11-11', '2026-12-11')];
    expect(ageOf(portions, local('2026-11-05'), 'p')?.frozen).toBe(0);
    expect(ageOf(portions, local('2026-11-21'))?.frozen).toBe(0);
    expect(ageOf(portions, local('2026-11-21'), 'p')?.frozen).toBe(10);
  });

  it("keeps a thawed portion's own age, for the brews that were ground from it", () => {
    const portions = [portion('p', '2026-11-11', '2026-12-01', 0.25)];
    expect(ageOf(portions, local('2026-12-05'), 'p')?.frozen).toBe(20);
    expect(ageOf(portions, local('2026-12-05'))?.frozen).toBe(5);
  });

  it('starts a portion from the age the counter had when it was frozen', () => {
    const portions = [
      portion('p', '2026-11-11', '2026-11-21', 0.5),
      portion('q', '2026-11-25'),
      portion('r', '2026-11-15'),
    ];
    const at = local('2026-11-30');
    expect(ageOf(portions, at, 'q')?.frozen).toBe(5 + 5);
    // Frozen before p was thawed, so p's days are not in it.
    expect(ageOf(portions, at, 'r')?.frozen).toBe(15);
  });

  it('takes a lot it does not know for the counter', () => {
    const portions = [portion('p', '2026-11-11', '2026-12-01', 0.25)];
    const at = local('2026-12-05');
    expect(ageOf(portions, at, 'gone')).toEqual(ageOf(portions, at));
  });
});

describe('effective age: the hour that repeats', () => {
  // The clocks go back from 02:00 to 01:00 at 06:00 UTC, so 05:50 UTC is 01:50 and 06:10 is 01:10.
  const age = (portions: AgedPortion[], at: string, lot = 'counter') =>
    beanAge({ roastDate: '2026-09-01', portions, at, zone, lot })!;
  const whole = (id: string, frozenAt: string, thawedAt: string | null): AgedPortion => ({
    id,
    frozenAt,
    thawedAt,
    thawShare: thawedAt === null ? null : 1,
  });
  const thawed = whole('p', '2026-09-11T04:00:00.000Z', '2026-11-01T05:50:00.000Z');

  it('keeps a thaw that has just happened', () => {
    expect(age([thawed], '2026-11-01T05:55:00.000Z').effective).toBeCloseTo(14.09, 2);
    expect(age([thawed], '2026-11-01T06:10:00.000Z').effective).toBeCloseTo(14.06, 2);
  });

  it('freezes what was thawed before it, and not what is thawed after it', () => {
    const at = '2026-11-02T05:00:00.000Z';
    const after = whole('q', '2026-11-01T06:10:00.000Z', null);
    expect(age([thawed, after], at, 'q').frozen).toBeCloseTo(51.08 + 0.95, 1);
    const later = { ...thawed, thawedAt: '2026-11-01T06:20:00.000Z' };
    expect(age([later, after], at, 'q').frozen).toBeCloseTo(0.95, 1);
  });

  it('never makes beans younger than new', () => {
    const portions = [whole('p', '2026-11-01T04:00:00.000Z', '2026-11-01T05:50:00.000Z')];
    const input = { roastDate: '2026-11-01', portions, zone, lot: 'counter' };
    expect(effectiveAge({ ...input, at: '2026-11-01T06:01:00.000Z' })).toBeGreaterThan(0);
  });
});

describe('effective age: random bags', () => {
  const HOUR = 3_600_000;
  const REPEAT = Date.parse('2026-11-01T06:00:00.000Z');
  const roast = Date.parse('2026-08-01T00:00:00.000-04:00');
  const random = seededRandom(12);
  /** A time in the months after the roast, and often one around the hour that repeats. */
  const time = (from: number, hours: number) => {
    const near = REPEAT + random.int(-12, 12) * (HOUR / 6);
    return near > from && random.chance(0.2) ? near : from + random.int(0, hours) * HOUR;
  };
  const bags = Array.from({ length: 300 }, () => {
    const portions = Array.from({ length: random.int(1, 6) }, (_, index): AgedPortion => {
      const frozenAt = time(roast - 48 * HOUR, 24 * 150);
      const thawedAt = random.chance(0.7) ? time(frozenAt, 24 * 90) : null;
      return {
        id: `p${index}`,
        frozenAt,
        thawedAt,
        thawShare: thawedAt === null ? null : random.pick([0, 1, random.next()]),
      };
    });
    const instants = Array.from({ length: 10 }, () => time(roast, 24 * 260));
    instants.sort((a, b) => a - b);
    return { portions, instants, lots: ['counter', ...portions.map(({ id }) => id)] };
  });
  const at = (portions: AgedPortion[], instant: number, lot: string) =>
    beanAge({ roastDate: '2026-08-01', portions, at: instant, zone, lot })!;

  it('never falls as time passes, except when a portion is mixed in', () => {
    let compared = 0;
    for (const { portions, instants, lots } of bags) {
      const thaws = portions.flatMap(({ thawedAt }) =>
        thawedAt === null ? [] : [Number(thawedAt)],
      );
      for (const lot of lots) {
        // Beans are on the counter until their portion is frozen, and by themselves from then on.
        const own = portions.find(({ id }) => id === lot);
        const leftCounter = own ? Number(own.frozenAt) : Number.POSITIVE_INFINITY;
        const ages = instants.map((instant) => at(portions, instant, lot).effective);
        for (let index = 1; index < instants.length; index += 1) {
          const from = instants[index - 1]!;
          const to = instants[index]!;
          if (thaws.some((thaw) => from < thaw && thaw <= Math.min(to, leftCounter))) continue;
          compared += 1;
          const goesBack = from < REPEAT && REPEAT <= to ? 1 / 24 : 0;
          expect(ages[index]).toBeGreaterThanOrEqual(ages[index - 1]! - goesBack - 1e-9);
        }
      }
    }
    expect(compared).toBeGreaterThan(5000);
  });

  it.each([0, 60, 120, 180, 240])(
    'never counts a frozen moment twice, however the portions overlap (60 bags from %d)',
    (first) => {
      const start = dayNumber('2026-08-01');
      for (const { portions, instants, lots } of bags.slice(first, first + 60)) {
        for (const instant of instants) {
          const now = localDay(instant, zone);
          const repeated = instant >= REPEAT ? 1 / 24 : 0;
          const spans = portions
            .map(({ frozenAt, thawedAt }) => ({
              from: Math.max(start, localDay(frozenAt, zone)),
              to: Math.min(now, thawedAt === null ? now : localDay(thawedAt, zone)),
            }))
            .sort((a, b) => a.from - b.from);
          let anyFrozen = 0;
          let covered = start;
          for (const { from, to } of spans) {
            anyFrozen += Math.max(0, to - Math.max(from, covered));
            covered = Math.max(covered, to);
          }
          for (const lot of lots) {
            const { elapsed, frozen, effective } = at(portions, instant, lot);
            expect(frozen).toBeGreaterThanOrEqual(0);
            expect(frozen).toBeLessThanOrEqual(anyFrozen + repeated + 1e-9);
            expect(effective).toBeGreaterThanOrEqual(0.08 * elapsed - 1e-9);
            expect(effective).toBeLessThanOrEqual(elapsed + 1e-9);
          }
        }
      }
    },
  );
});

describe('which lot', () => {
  const held = (id: string, frozen: string, weightGrams: number, thawed: string | null = null) => ({
    ...portion(id, frozen, thawed),
    weightGrams,
  });
  const portions = [
    held('empty', '2026-11-02', 0),
    held('thawed', '2026-11-03', 50, '2026-11-20'),
    held('later', '2026-11-06', 50),
    held('b', '2026-11-05', 50),
    held('a', '2026-11-05', 50),
  ];

  it('uses the open portion with beans that was frozen first, then by id', () => {
    expect(firstOpenPortion(portions)?.id).toBe('a');
    expect(firstOpenPortion(portions.slice(0, 2))).toBeNull();
  });

  it("shows a frozen bag's portion and any other bag's counter", () => {
    expect(shownLot('frozen', portions)).toBe('a');
    expect(shownLot('frozen', [])).toBe('counter');
    expect(shownLot('active', portions)).toBe('counter');
    expect(shownLot('finished', portions)).toBe('counter');
  });

  it('takes a brew from its portion when it was ground frozen before the thaw', () => {
    const brew = (day: string, freezeIntervalId: string | null, groundFrozen = true) =>
      brewLot({ brewedAt: local(day), groundFrozen, freezeIntervalId }, portions);
    expect(brew('2026-11-10', 'a')).toBe('a');
    expect(brew('2026-11-19', 'thawed')).toBe('thawed');
    expect(brew('2026-11-20', 'thawed')).toBe('counter');
    expect(brew('2026-11-10', 'gone')).toBe('counter');
    expect(brew('2026-11-10', null)).toBe('counter');
    expect(brew('2026-11-10', null, false)).toBe('counter');
  });
});
