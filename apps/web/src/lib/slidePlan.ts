/** A row, or a group of them such as a day, as it is on the screen at one moment. */
export type Place = {
  key: string;
  /** The group it is in, which carries it along. */
  parent: string | null;
  top: number;
  bottom: number;
  /** The height of the card in it, or of the card that it is. */
  card: number | null;
};

export type SlidePlan = {
  /** How far each is drawn from its new place at first, on top of what its group is. */
  shifts: Map<string, number>;
  /** How much higher than now each card is at first. */
  cards: Map<string, number>;
  /** What was added here, and fades in. */
  arriving: string[];
  /** What was taken away here, and fades out. */
  leaving: string[];
};

/** A shift or a height that nobody sees. */
const LEAST_PX = 0.5;

/** What stands before each in its group, of those that were there before and still are. */
function neighbours(places: ReadonlyMap<string, Place>, others: ReadonlyMap<string, Place>) {
  const last = new Map<string | null, string>();
  const before = new Map<string, string>();
  for (const { key, parent } of places.values()) {
    if (!others.has(key)) continue;
    before.set(key, `${parent} ${last.get(parent)}`);
    last.set(parent, key);
  }
  return before;
}

/**
 * How far above or below its new place each was drawn. One that was not there comes along with what
 * is next to it: a long list leaves out what is far from the screen, and draws it as it gets near.
 * `isNew` says which are really new, and stand where they are.
 */
function distances(
  was: ReadonlyMap<string, Place>,
  is: ReadonlyMap<string, Place>,
  isNew: (key: string) => boolean,
) {
  const groups = new Map<string | null, Place[]>();
  for (const place of is.values())
    groups.set(place.parent, [...(groups.get(place.parent) ?? []), place]);
  const own = new Map<string, number>();
  for (const group of groups.values()) {
    const from = group.map(({ key, top }) => {
      const old = was.get(key);
      return old && old.top - top;
    });
    let near = from.find((by) => by !== undefined);
    for (const [index, { key }] of group.entries()) {
      near = from[index] ?? near;
      if (near !== undefined && !isNew(key)) own.set(key, near);
    }
  }
  // The others go with their group.
  return function distance(key: string | null): number {
    if (key === null) return 0;
    return own.get(key) ?? distance(is.get(key)?.parent ?? null);
  };
}

/**
 * How a list gets from where it `was` to where it `is`, both in the order of the page, or null when
 * none of the rows that came, went or changed places did so by the user's own hand (`isOwn`): what
 * sync, a filter or a search does shows at once.
 *
 * Only what is on the screen before or after moves, `height` being the screen's.
 */
export function planSlide(
  was: ReadonlyMap<string, Place>,
  is: ReadonlyMap<string, Place>,
  { isOwn, height }: { isOwn: (key: string) => boolean; height: number },
): SlidePlan | null {
  const [stoodAfter, standsAfter] = [neighbours(was, is), neighbours(is, was)];
  const changed = [...new Set([...was.keys(), ...is.keys()])].filter(
    (key) =>
      isOwn(key) && (was.has(key) !== is.has(key) || stoodAfter.get(key) !== standsAfter.get(key)),
  );
  if (changed.length === 0) return null;

  /** Changed here, or a group that came or went with a row that was. */
  const isOfChange = (key: string, places: ReadonlyMap<string, Place>) =>
    changed.includes(key) || changed.some((each) => places.get(each)?.parent === key);
  const isSeen = ({ top, bottom }: Place, by = 0) => bottom + by > 0 && top + by < height;
  const plan: SlidePlan = { shifts: new Map(), cards: new Map(), arriving: [], leaving: [] };

  // Its card would hide it on the way from another one, so it goes there and comes here.
  const isRegrouped = (key: string) =>
    was.has(key) && is.has(key) && was.get(key)?.parent !== is.get(key)?.parent;
  const isNew = (key: string) => isRegrouped(key) || (!was.has(key) && isOfChange(key, is));
  const distance = distances(was, is, isNew);
  for (const place of is.values()) {
    const { key, parent } = place;
    const old = was.get(key);
    const by = distance(key);
    if (!isSeen(place) && !isSeen(place, by)) continue;
    if (isNew(key) && isSeen(place) && !(parent && isNew(parent))) plan.arriving.push(key);
    const own = by - distance(parent);
    // Further than the screen is high it would only be faster.
    if (Math.abs(own) >= LEAST_PX) plan.shifts.set(key, Math.max(-height, Math.min(height, own)));
    const higher = (old?.card ?? 0) - (place.card ?? 0);
    if (old?.card && place.card && Math.abs(higher) >= LEAST_PX) plan.cards.set(key, higher);
  }
  for (const place of was.values()) {
    const { key, parent } = place;
    // A group that is gone has it in its own copy, and one that moves would leave it behind.
    const goesWithGroup =
      parent !== null && (!is.has(parent) || Math.abs(distance(parent)) >= LEAST_PX);
    const isGone = isRegrouped(key) || (!is.has(key) && isOfChange(key, was));
    if (isGone && !goesWithGroup && isSeen(place)) plan.leaving.push(key);
  }
  return plan;
}
