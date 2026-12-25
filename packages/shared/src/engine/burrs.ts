import type { BurrEventType } from '../lists';
import { type Instant, instantMs } from './days';
import { roundTo } from './rounding';

export type BurrEvent = {
  grinderId: string;
  eventType: BurrEventType;
  occurredAt: Instant;
  zeroOffsetDelta: number | null;
};

export type LoggedGrind = { brewedAt: Instant; grindSetting: number };
export type StitchedGrind = { raw: number; adjusted: number; baseline: number };

/**
 * A grinder's events made ready to translate many readings (docs/algorithms.md, "Burr baselines and
 * zero offsets"). Events of other grinders are ignored.
 */
export function burrHistory(grinderId: string, events: readonly BurrEvent[]) {
  const own = events
    .filter((event) => event.grinderId === grinderId)
    .map((event) => ({ ...event, ms: instantMs(event.occurredAt) }));
  const swaps = own.filter(({ eventType }) => eventType === 'swap_burrs').map(({ ms }) => ms);
  const baselineOf = (ms: number) => swaps.filter((swap) => swap <= ms).length;
  const adjustments = own
    .filter(({ eventType }) => eventType === 'adjust_zero')
    .map(({ ms, zeroOffsetDelta }) => ({
      ms,
      delta: zeroOffsetDelta ?? 0,
      baseline: baselineOf(ms),
    }));

  return {
    /** The baseline of the burrs that are in the grinder now. */
    currentBaseline: swaps.length,
    /** How many burr swaps the grinder has had by an instant. */
    baselineAt: (at: Instant) => baselineOf(instantMs(at)),
    /** A reading on the last zero point of its own baseline. */
    stitch({ brewedAt, grindSetting: raw }: LoggedGrind): StitchedGrind {
      const brewed = instantMs(brewedAt);
      const baseline = baselineOf(brewed);
      let shift = 0;
      for (const { ms, delta, baseline: of } of adjustments) {
        if (of === baseline && brewed < ms) shift += delta;
      }
      return { raw, adjusted: roundTo(raw + shift, 2), baseline };
    },
  };
}

/** One reading translated. For many of one grinder, use `burrHistory`. */
export function stitch(brew: LoggedGrind & { grinderId: string }, events: readonly BurrEvent[]) {
  return burrHistory(brew.grinderId, events).stitch(brew);
}
