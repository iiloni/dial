import type { BurrEventType } from '../lists';
import { type Instant, instantMs } from './days';
import { roundTo } from './rounding';

export type BurrEvent = {
  grinderId: string;
  eventType: BurrEventType;
  occurredAt: Instant;
  zeroOffsetDelta: number | null;
};

/** The baseline of a grinder at an instant: how many burr swaps it has had by then. */
export function baselineAt(grinderId: string, at: Instant, events: readonly BurrEvent[]) {
  const ms = instantMs(at);
  return events.filter(
    (event) =>
      event.grinderId === grinderId &&
      event.eventType === 'swap_burrs' &&
      instantMs(event.occurredAt) <= ms,
  ).length;
}

/** The baseline of the burrs that are in a grinder now. */
export function currentBaseline(grinderId: string, events: readonly BurrEvent[]) {
  return events.filter((event) => event.grinderId === grinderId && event.eventType === 'swap_burrs')
    .length;
}

export type StitchedGrind = { raw: number; adjusted: number; baseline: number };

/**
 * A reading on the last zero point of its own baseline (docs/algorithms.md, "Burr baselines and
 * zero offsets"). Events of other grinders are ignored.
 */
export function stitch(
  brew: { grinderId: string; brewedAt: Instant; grindSetting: number },
  events: readonly BurrEvent[],
): StitchedGrind {
  const { grinderId, brewedAt, grindSetting: raw } = brew;
  const baseline = baselineAt(grinderId, brewedAt, events);
  const brewed = instantMs(brewedAt);
  let shift = 0;
  for (const event of events) {
    if (
      event.grinderId === grinderId &&
      event.eventType === 'adjust_zero' &&
      brewed < instantMs(event.occurredAt) &&
      baselineAt(grinderId, event.occurredAt, events) === baseline
    ) {
      shift += event.zeroOffsetDelta ?? 0;
    }
  }
  return { raw, adjusted: roundTo(raw + shift, 2), baseline };
}
