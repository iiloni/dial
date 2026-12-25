import { describe, expect, it } from 'vitest';
import { seededRandom } from '../testRandom';
import { type BurrEvent, burrHistory, stitch } from './burrs';
import { roundTo } from './rounding';

const adjust = (occurredAt: string | number, zeroOffsetDelta: number | null): BurrEvent => ({
  grinderId: 'g',
  eventType: 'adjust_zero',
  occurredAt,
  zeroOffsetDelta,
});
const swap = (occurredAt: string | number): BurrEvent => ({
  grinderId: 'g',
  eventType: 'swap_burrs',
  occurredAt,
  zeroOffsetDelta: null,
});
const brew = (brewedAt: string | number, grindSetting: number) => ({
  grinderId: 'g',
  brewedAt,
  grindSetting,
});

const history = [
  adjust('2026-11-05T12:00:00.000-05:00', 1.5),
  swap('2026-11-20T12:00:00.000-05:00'),
  adjust('2026-12-01T12:00:00.000-05:00', -0.4),
  adjust('2026-12-10T12:00:00.000-05:00', 0.2),
  adjust('2026-12-12T12:00:00.000-05:00', null),
];

describe('stitch', () => {
  it.each([
    ['2026-11-01T12:00:00.000-05:00', 10, 0, 11.5],
    ['2026-11-05T12:00:00.000-05:00', 10, 0, 10],
    ['2026-11-25T12:00:00.000-05:00', 4.3, 1, 4.1],
    ['2026-12-05T12:00:00.000-05:00', 4.3, 1, 4.5],
    ['2026-12-15T12:00:00.000-05:00', 4.3, 1, 4.3],
  ])('translates a brew at %s from %d on baseline %d to %d', (at, raw, baseline, adjusted) => {
    expect(stitch(brew(at, raw), history)).toEqual({ raw, adjusted, baseline });
    expect(stitch(brew(at, raw), history.toReversed())).toEqual({ raw, adjusted, baseline });
  });

  it('never translates across a swap', () => {
    const events = [swap('2026-11-20T12:00:00Z'), adjust('2026-11-21T12:00:00Z', 3)];
    expect(stitch(brew('2026-11-19T12:00:00Z', 5), events).adjusted).toBe(5);
    expect(stitch(brew('2026-11-20T12:00:00Z', 5), events).adjusted).toBe(8);
  });

  it('counts an adjustment at the moment of a swap for the new burrs', () => {
    const events = [adjust('2026-11-20T12:00:00Z', 3), swap('2026-11-20T12:00:00Z')];
    expect(stitch(brew('2026-11-19T12:00:00Z', 5), events)).toMatchObject({ adjusted: 5 });
  });

  it("ignores other grinders' events", () => {
    const others = history.map((event) => ({ ...event, grinderId: 'other' }));
    expect(stitch(brew('2026-11-01T12:00:00Z', 10), others)).toEqual({
      raw: 10,
      adjusted: 10,
      baseline: 0,
    });
    expect(burrHistory('g', [...history, ...others]).currentBaseline).toBe(1);
  });

  it('works with no events', () => {
    expect(stitch(brew('2026-11-01T12:00:00Z', 10), []).adjusted).toBe(10);
    expect(burrHistory('g', []).currentBaseline).toBe(0);
  });

  it('gives the logged value when it is translated back, for any history', () => {
    const random = seededRandom(34);
    for (let run = 0; run < 2000; run += 1) {
      const events = Array.from({ length: random.int(0, 12) }, () => {
        const at = random.int(0, 1000);
        if (random.chance(0.2)) return swap(at);
        return adjust(at, random.chance(0.1) ? null : random.int(-2000, 2000) / 100);
      });
      const raw = random.int(-1000, 4000) / 100;
      const logged = brew(random.int(0, 1000), raw);
      const there = stitch(logged, events);
      expect(there.raw).toBe(raw);
      expect(there.baseline).toBe(burrHistory('g', events).baselineAt(logged.brewedAt));

      // Undo every adjustment of the brew's baseline: the zero is where it was when it was logged.
      const undone = events.map((event) => ({
        ...event,
        zeroOffsetDelta: event.zeroOffsetDelta === null ? null : -event.zeroOffsetDelta,
      }));
      const back = stitch({ ...logged, grindSetting: there.adjusted }, undone);
      expect(back.adjusted).toBe(roundTo(raw, 2));
    }
  });
});
