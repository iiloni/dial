import { type BurrEvent, burrHistory } from '@dial/shared/engine/burrs';
import { type Instant, instantMs } from '@dial/shared/engine/days';
import { roundTo } from '@dial/shared/engine/rounding';
import { type GrinderScale, snap } from '@dial/shared/engine/scale';

type Brew = { brewedAt: Instant; grindSetting: number | null };

/**
 * What an entry in the Burr & Zero Log makes of an old setting, for before it is saved. The example
 * is the last brew the entry moves, or the middle of the scale while there is none.
 */
export function zeroPreview({
  grinder,
  brews,
  events,
  occurredAt,
  delta,
}: {
  grinder: GrinderScale & { id: string };
  /** Of this grinder, newest first. */
  brews: readonly Brew[];
  /** Its log, without the entry this is about. */
  events: readonly BurrEvent[];
  occurredAt: Instant;
  delta: number;
}) {
  const entry: BurrEvent = {
    grinderId: grinder.id,
    eventType: 'adjust_zero',
    occurredAt,
    zeroOffsetDelta: delta,
  };
  const history = burrHistory(grinder.id, [...events, entry]);
  const baseline = history.baselineAt(occurredAt);
  let last: { from: number; to: number } | undefined;
  for (const { brewedAt, grindSetting } of brews) {
    if (grindSetting === null || instantMs(brewedAt) >= instantMs(occurredAt)) continue;
    const { raw, adjusted, baseline: own } = history.stitch({ brewedAt, grindSetting });
    if (own !== baseline) continue;
    last = { from: raw, to: adjusted };
    break;
  }
  const middle = snap((grinder.scaleMin + grinder.scaleMax) / 2, grinder);
  const isOff = (value: number) => value < grinder.scaleMin || value > grinder.scaleMax;
  const { from, to } = last ?? { from: middle, to: roundTo(middle + delta, 2) };
  return {
    from,
    to,
    isBrew: last !== undefined,
    /** Whether the burrs it is about are still in the grinder. */
    isCurrent: baseline === history.currentBaseline,
    /** The entry takes it off the scale: most likely the sign is the wrong way round. */
    isOffScale: isOff(to) && !isOff(from),
  };
}
