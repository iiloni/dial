import { type Instant, instantMs } from './days';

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
  const firstId = ({ id: from }: B) => {
    const seen = new Set<string>();
    let id = from;
    for (;;) {
      seen.add(id);
      const previous = all.get(id)?.previousBrewId ?? null;
      if (previous === null || seen.has(previous)) return id;
      id = previous;
    }
  };
  const first = firstId(brew);
  return [...all.values()]
    .filter((other) => other.deletedAt === null && firstId(other) === first)
    .sort(
      (a, b) =>
        instantMs(a.brewedAt) - instantMs(b.brewedAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
}
