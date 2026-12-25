import type { ScaleDirection } from '../lists';
import type { StitchedGrind } from './burrs';
import { type Instant, instantMs } from './days';
import { roundTo } from './rounding';

/** A brew as far as its place among the shots before and after it goes. */
export type ChainedBrew = {
  id: string;
  previousBrewId: string | null;
  brewedAt: Instant;
  deletedAt: Instant | null;
};

const byId = <B extends ChainedBrew>(brews: readonly B[]) =>
  new Map(brews.map((brew) => [brew.id, brew]));

/** The brews this one leads back through, latest first. Deleted ones are passed over. */
export function earlierBrews<B extends ChainedBrew>(
  brew: Pick<ChainedBrew, 'previousBrewId'>,
  brews: readonly B[],
): B[] {
  const all = byId(brews);
  const earlier = new Set<B>();
  let previous = all.get(brew.previousBrewId ?? '');
  while (previous && !earlier.has(previous)) {
    earlier.add(previous);
    previous = all.get(previous.previousBrewId ?? '');
  }
  return [...earlier].filter(({ deletedAt }) => deletedAt === null);
}

/**
 * Every brew that leads back to the same first brew as `brew`, oldest first, without the deleted
 * ones (docs/algorithms.md, "Sessions"). `brew` need not be among `brews` yet.
 */
export function brewSession<B extends ChainedBrew>(brew: B, brews: readonly B[]): B[] {
  const all = byId([...brews, brew]);
  // Kept for every brew on the way, so that long chains are walked once.
  const firsts = new Map<string, string>();
  const firstId = ({ id: from }: B) => {
    const seen = new Set<string>();
    let id = from;
    for (;;) {
      seen.add(id);
      const previous = all.get(id)?.previousBrewId ?? null;
      if (previous === null) break;
      // A loop, which only a broken row could make, has no first one to keep.
      if (seen.has(previous)) return id;
      id = previous;
      if (firsts.has(id)) break;
    }
    const first = firsts.get(id) ?? id;
    for (const each of seen) firsts.set(each, first);
    return first;
  };
  const first = firstId(brew);
  return [...all.values()]
    .filter((other) => other.deletedAt === null && firstId(other) === first)
    .sort(
      (a, b) =>
        instantMs(a.brewedAt) - instantMs(b.brewedAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
}

/** A shot's grind for comparing: what it was ground on, and its reading from `stitch`. */
export type ShotGrind = { grinderId: string | null; grind: StitchedGrind | null };

export type GrindChange =
  /** Settings of two grinders, or of two sets of burrs, say nothing about each other. */
  | { kind: 'other_grinder' | 'burrs_swapped' }
  | {
      kind: 'moved';
      /** In the grinder's own units, on one zero point. 0 for the same grind. */
      by: number;
      way: 'finer' | 'coarser' | null;
      /** The dial reads something else for the same grind since. */
      zeroMoved: boolean;
    };

/**
 * How the grind went from one shot to the next (docs/algorithms.md, "From one shot to the next").
 * Null when there is nothing to compare. `direction` is that of the grinder both were ground on.
 */
export function grindChange(
  from: ShotGrind,
  to: ShotGrind,
  direction: ScaleDirection | null,
): GrindChange | null {
  if (from.grinderId !== to.grinderId) return { kind: 'other_grinder' };
  if (!from.grind || !to.grind || !direction) return null;
  if (from.grind.baseline !== to.grind.baseline) return { kind: 'burrs_swapped' };
  const by = roundTo(to.grind.adjusted - from.grind.adjusted, 2);
  const isFiner = direction === 'lower_is_finer' ? by < 0 : by > 0;
  return {
    kind: 'moved',
    by: Math.abs(by),
    way: by === 0 ? null : isFiner ? 'finer' : 'coarser',
    zeroMoved: roundTo(to.grind.raw - from.grind.raw, 2) !== by,
  };
}
