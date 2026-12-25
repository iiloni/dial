import {
  type Archetype,
  archetypeSchema,
  type Bag,
  type BrewLog,
  type BurrZeroEvent,
  type Coffee,
  type FreezeInterval,
  type Grinder,
} from '@dial/shared';
import { brewLot, effectiveAge } from '@dial/shared/engine/age';
import { burrHistory, type StitchedGrind } from '@dial/shared/engine/burrs';
import { instantMs } from '@dial/shared/engine/days';
import { type TrendLine, trendLines } from '@dial/shared/engine/trend';
import { groupBy } from './groupBy';

/**
 * What the drift chart shows of the rows (docs/spec.md, "Drift"), in three steps, so that turning a
 * bag off does not work out every age again: the subject, its marks, and the view of those.
 * The numbers are the engine's.
 */

export type Feeding = 'normal' | 'slow' | 'both';

/** What the user picked. Null, or what is no longer there, is what the chart would open on. */
export type DriftChoice = {
  coffeeId: string | null;
  grinderId: string | null;
  archetype: Archetype | null;
  /** The burrs in the grinder now, all of them, or those that the swap of this id ended. */
  baseline: 'current' | 'all' | (string & {}) | null;
  feeding: Feeding | null;
  frozen: boolean;
  /** Bags that are turned off. */
  hidden: readonly string[];
  /** The bag that stands out from the others. */
  bagId: string | null;
};

export const NO_CHOICE: DriftChoice = {
  coffeeId: null,
  grinderId: null,
  archetype: null,
  baseline: null,
  feeding: null,
  frozen: false,
  hidden: [],
  bagId: null,
};

export type DriftRows = {
  /** Newest first, with the deleted ones. */
  brews: readonly BrewLog[];
  bags: readonly Bag[];
  coffees: readonly Coffee[];
  grinders: readonly Grinder[];
};

/** Why a brew has no place in the chart. */
export type LeftOut = 'date' | 'grind' | 'grinder' | 'deleted';

export type DriftSubject = {
  /** Those with a brew, the last brewed first. */
  coffees: Coffee[];
  coffee: Coffee;
  /** What the coffee was brewed with, the last used first. Empty when nothing can be shown. */
  grinders: Grinder[];
  grinder: Grinder | null;
  archetypes: Archetype[];
  archetype: Archetype | null;
  /** The brews of this coffee, grinder and archetype that have a place in the chart. */
  brews: BrewLog[];
  bags: ReadonlyMap<string, Bag>;
  /** How many have none, by the first reason that holds. */
  leftOut: Record<LeftOut, number>;
  /** The bag last brewed from that only lacks a roast date. */
  undatedBagId: string | null;
};

const LEFT_OUT_NONE: Record<LeftOut, number> = { date: 0, grind: 0, grinder: 0, deleted: 0 };

function whyLeftOut(brew: BrewLog, bag: Bag): LeftOut | null {
  if (brew.deletedAt !== null) return 'deleted';
  if (brew.grinderId === null) return 'grinder';
  if (brew.grindSetting === null) return 'grind';
  return bag.roastDate === null ? 'date' : null;
}

/** The coffee, grinder and way of brewing on show, or null before anything was brewed. */
export function driftSubject(
  { brews, bags: bagRows, coffees: coffeeRows, grinders: grinderRows }: DriftRows,
  choice: Pick<DriftChoice, 'coffeeId' | 'grinderId' | 'archetype'>,
): DriftSubject | null {
  const bags = new Map(bagRows.map((bag) => [bag.id, bag]));
  const coffeeOf = new Map(coffeeRows.map((coffee) => [coffee.id, coffee]));
  const grinderOf = new Map(grinderRows.map((grinder) => [grinder.id, grinder]));
  // What a brew names can still be on its way: they stream apart.
  const known = brews.flatMap((brew) => {
    const bag = bags.get(brew.bagId);
    const isKnown = bag && coffeeOf.has(brew.coffeeId);
    if (!isKnown || (brew.grinderId && !grinderOf.has(brew.grinderId))) return [];
    return [{ brew, why: whyLeftOut(brew, bag) }];
  });
  const isShown = ({ why }: { why: LeftOut | null }) => why === null;
  /** What to open on: a brew that shows at once, one that can be turned on, or any. */
  const lead = (from: typeof known) =>
    from.find((each) => isShown(each) && !each.brew.groundFrozen) ?? from.find(isShown);

  const live = known.filter(({ why }) => why !== 'deleted');
  const coffees = rowsOf(live, ({ brew }) => coffeeOf.get(brew.coffeeId));
  const coffee =
    coffees.find(({ id }) => id === choice.coffeeId) ??
    coffeeOf.get((lead(live) ?? live[0])?.brew.coffeeId ?? '');
  if (!coffee) return null;

  const own = known.filter(({ brew }) => brew.coffeeId === coffee.id);
  const shown = own.filter(isShown);
  const grinders = rowsOf(shown, ({ brew }) => grinderOf.get(brew.grinderId ?? ''));
  const grinder =
    grinders.find(({ id }) => id === choice.grinderId) ??
    grinderOf.get(lead(shown)?.brew.grinderId ?? '') ??
    null;
  const ground = shown.filter(({ brew }) => brew.grinderId === grinder?.id);
  const used = new Set(ground.map(({ brew }) => brew.archetype));
  const archetypes = archetypeSchema.options.filter((each) => used.has(each));
  const archetype =
    archetypes.find((each) => each === choice.archetype) ?? lead(ground)?.brew.archetype ?? null;

  const leftOut = { ...LEFT_OUT_NONE };
  for (const { brew, why } of own) {
    if (!why || (archetype && brew.archetype !== archetype)) continue;
    // One without a grinder could be of any.
    if (grinder && brew.grinderId && brew.grinderId !== grinder.id) continue;
    leftOut[why] += 1;
  }
  return {
    coffees,
    coffee,
    grinders,
    grinder,
    archetypes,
    archetype,
    brews: ground.filter(({ brew }) => brew.archetype === archetype).map(({ brew }) => brew),
    bags,
    leftOut,
    undatedBagId: own.find(({ why }) => why === 'date')?.brew.bagId ?? null,
  };
}

/** The rows that a list leads to, each once, in the order they come up. */
function rowsOf<T, Row extends { id: string }>(
  list: readonly T[],
  of: (one: T) => Row | undefined,
) {
  const found = new Map<string, Row>();
  for (const one of list) {
    const row = of(one);
    if (row && !found.has(row.id)) found.set(row.id, row);
  }
  return [...found.values()];
}

export type Mark = StitchedGrind & { key: string; brew: BrewLog; bag: Bag; age: number };

export type DriftMarks = {
  marks: Mark[];
  /** The baseline of the burrs in the grinder now. */
  currentBaseline: number;
  /** When each baseline but the current one ended. */
  swaps: BurrZeroEvent[];
  /** Of this grinder alone. */
  events: readonly BurrZeroEvent[];
  portions: ReadonlyMap<string, FreezeInterval[]>;
  zone: string;
};

/** Every brew of the subject at its age, by its bag as it is now, and at its grind. */
export function driftMarks(
  { brews, bags, grinder }: Pick<DriftSubject, 'brews' | 'bags' | 'grinder'>,
  events: readonly BurrZeroEvent[],
  freezeIntervals: readonly FreezeInterval[],
  zone: string,
): DriftMarks {
  const portions = groupBy(freezeIntervals, ({ bagId }) => bagId);
  const history = burrHistory(grinder?.id ?? '', events);
  const own = events.filter(({ grinderId }) => grinderId === grinder?.id);
  const marks = brews.flatMap((brew): Mark[] => {
    const bag = bags.get(brew.bagId);
    if (!bag || brew.grindSetting === null) return [];
    const stays = portions.get(bag.id) ?? [];
    const { roastDate } = bag;
    const lot = brewLot(brew, stays);
    const age = effectiveAge({ roastDate, portions: stays, at: brew.brewedAt, zone, lot });
    if (age === null) return [];
    const { brewedAt, grindSetting } = brew;
    return [{ key: brew.id, brew, bag, age, ...history.stitch({ brewedAt, grindSetting }) }];
  });
  return {
    marks,
    currentBaseline: history.currentBaseline,
    swaps: own
      .filter(({ eventType }) => eventType === 'swap_burrs')
      .sort((a, b) => instantMs(a.occurredAt) - instantMs(b.occurredAt)),
    events: own,
    portions,
    zone,
  };
}

/** An event of the grinder, at the age a bag had by then. */
export type EventMark = { key: string; event: BurrZeroEvent; bag: Bag; age: number };

export type DriftView = {
  /** Those with brews, the current one first. */
  baselines: number[];
  baseline: number | 'all';
  /** Whether there are brews fed both ways to choose from. */
  hasBothFeedings: boolean;
  feeding: Feeding;
  /** Ground from frozen, whether they are on show or not. */
  frozenCount: number;
  /** The last brewed first, also those turned off. */
  bags: { bag: Bag; brews: number; isHidden: boolean }[];
  /** The bag that stands out, while it is on show. */
  bagId: string | null;
  marks: Mark[];
  events: EventMark[];
  lines: TrendLine[];
};

const isFed = (feeding: Feeding, slowFed: boolean) =>
  feeding === 'both' || (feeding === 'slow') === slowFed;

/** What is left of the marks by the user's choice, with the trend of just those. */
export function driftView(all: DriftMarks, choice: DriftChoice): DriftView {
  const { currentBaseline, swaps, events, portions, zone } = all;
  /** What it opens on goes by the brews that show at once, or by the frozen ones without any. */
  const atOnce = (marks: Mark[]) => {
    const thawed = marks.filter(({ brew }) => !brew.groundFrozen);
    return thawed.length > 0 ? thawed : marks;
  };
  const baselines = [...new Set(all.marks.map(({ baseline }) => baseline))].sort((a, b) => b - a);
  const swap = swaps.findIndex(({ id }) => id === choice.baseline);
  const wanted = choice.baseline === 'current' ? currentBaseline : swap;
  // New burrs with no brews yet have nothing to show, so the ones before them do.
  const latest = Math.max(...atOnce(all.marks).map(({ baseline }) => baseline));
  const baseline = choice.baseline === 'all' ? 'all' : baselines.includes(wanted) ? wanted : latest;
  const ground = all.marks.filter((mark) => baseline === 'all' || mark.baseline === baseline);

  const slow = ground.filter(({ brew }) => brew.slowFed).length;
  const hasBothFeedings = slow > 0 && slow < ground.length;
  const usually = atOnce(ground);
  const usual =
    usually.filter(({ brew }) => brew.slowFed).length > usually.length / 2 ? 'slow' : 'normal';
  const feeding = (hasBothFeedings && choice.feeding) || usual;
  const fed = ground.filter(({ brew }) => isFed(feeding, brew.slowFed));
  const thawed = choice.frozen ? fed : fed.filter(({ brew }) => !brew.groundFrozen);

  const hidden = new Set(choice.hidden);
  const ofBag = groupBy(thawed, ({ bag }) => bag.id);
  const marks = thawed.filter(({ bag }) => !hidden.has(bag.id));
  const shownBags = groupBy(marks, ({ bag }) => bag.id);
  return {
    baselines,
    baseline,
    hasBothFeedings,
    feeding,
    frozenCount: fed.filter(({ brew }) => brew.groundFrozen).length,
    bags: [...ofBag.values()].flatMap((brews) =>
      brews[0]
        ? [{ bag: brews[0].bag, brews: brews.length, isHidden: hidden.has(brews[0].bag.id) }]
        : [],
    ),
    bagId: choice.bagId !== null && shownBags.has(choice.bagId) ? choice.bagId : null,
    marks,
    events: [...shownBags.values()].flatMap((own) =>
      eventsOf(own, events, portions.get(own[0]?.bag.id ?? '') ?? [], zone),
    ),
    lines: trendLines(
      marks.map(({ age, adjusted, baseline: of, brew }) => ({
        age,
        grind: adjusted,
        baseline: of,
        slowFed: brew.slowFed,
        tasteBucket: brew.tasteBucket,
        groundFrozen: brew.groundFrozen,
      })),
    ),
  };
}

/** The grinder's events between the first and the last of a bag's brews. */
function eventsOf(
  brews: readonly Mark[],
  events: readonly BurrZeroEvent[],
  portions: readonly FreezeInterval[],
  zone: string,
): EventMark[] {
  const bag = brews[0]?.bag;
  if (!bag) return [];
  const times = brews.map(({ brew }) => instantMs(brew.brewedAt));
  const first = Math.min(...times);
  const last = Math.max(...times);
  return events.flatMap((event) => {
    const at = instantMs(event.occurredAt);
    if (at < first || at > last) return [];
    const { roastDate } = bag;
    const age = effectiveAge({ roastDate, portions, at: event.occurredAt, zone, lot: 'counter' });
    return age === null ? [] : [{ key: `${event.id} ${bag.id}`, event, bag, age }];
  });
}
