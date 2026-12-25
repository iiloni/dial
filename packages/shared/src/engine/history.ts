import type { Bag } from '../bags';
import type { BrewLog } from '../brews';
import type { Coffee } from '../coffees';
import type { FreezeInterval } from '../freezeIntervals';
import type { Grinder } from '../grinders';
import type { Archetype } from '../lists';
import { brewLot, effectiveAge, type Lot } from './age';
import { type BurrEvent, burrHistory } from './burrs';
import { type Instant, instantMs } from './days';
import { previousShot } from './guided';
import { type GrindPrediction, type PredictorBrew, predictGrind } from './predictor';

/** A bag with its coffee and its portions, as the calculations about brews need it. */
export type HistoryBag = Pick<Bag, 'id' | 'coffeeId' | 'roastDate' | 'status'> & {
  coffee: Pick<Coffee, 'roaster' | 'roastLevel' | 'process'>;
  /** All of this bag's, empty and thawed ones too. */
  portions: readonly Pick<
    FreezeInterval,
    'id' | 'frozenAt' | 'thawedAt' | 'thawShare' | 'weightGrams'
  >[];
};

export type HistoryRows = {
  /** In any order, with the deleted ones: a session leads back through them. */
  brews: readonly BrewLog[];
  bags: readonly HistoryBag[];
  grinders: readonly Grinder[];
  /** The Burr & Zero Log of every grinder. */
  events: readonly BurrEvent[];
  zone: string;
};

/** Whose grind to predict: a bag for a brewer's archetype, and how it will be ground. */
export type StartingGrind = {
  bag: HistoryBag;
  archetype: Archetype;
  /** Null for coffee that was bought ground, which has no grind to predict. */
  grinderId: string | null;
  slowFed: boolean;
  /** What is about to be ground: the counter, or a portion of the bag by its id. */
  lot: Lot;
  at: Instant;
};

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function groupBy<T>(rows: readonly T[], keyOf: (row: T) => string) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = keyOf(row);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return groups;
}

/**
 * Every brew made ready for the questions a page has about many bags at once: what was brewed last
 * with what, and where to start the grind. Make one for a set of rows and ask it as often as
 * needed. What takes long, the age of every brew, is worked out only for a prediction, and once.
 */
export function brewHistory({ brews, bags, grinders, events, zone }: HistoryRows) {
  const latestFirst = brews
    .filter(({ deletedAt }) => deletedAt === null)
    .map((brew) => ({ brew, ms: instantMs(brew.brewedAt) }))
    .sort((a, b) => b.ms - a.ms || byText(b.brew.id, a.brew.id))
    .map(({ brew }) => brew);
  const byId = new Map(latestFirst.map((brew) => [brew.id, brew]));
  const byBag = groupBy(latestFirst, ({ bagId }) => bagId);
  const byBrewer = groupBy(latestFirst, ({ brewerId }) => brewerId);
  const bagOf = new Map(bags.map((bag) => [bag.id, bag]));
  const burrs = new Map<string, ReturnType<typeof burrHistory>>();
  const samples = new Map<string, PredictorBrew[]>();

  /** Those a prediction can use, with their coffee and age as their bag is now. */
  function samplesFor(grinderId: string, archetype: Archetype) {
    const key = `${grinderId} ${archetype}`;
    const ready = samples.get(key);
    if (ready) return ready;
    const made = latestFirst.flatMap((brew): PredictorBrew[] => {
      if (
        brew.grinderId !== grinderId ||
        brew.archetype !== archetype ||
        brew.groundFrozen ||
        brew.grindSetting === null
      )
        return [];
      const bag = bagOf.get(brew.bagId);
      // Its bag is on its way: rows of different kinds stream apart.
      if (!bag) return [];
      const { coffeeId, coffee, roastDate, portions } = bag;
      const { roaster, roastLevel, process } = coffee;
      const lot = brewLot(brew, portions);
      const age = effectiveAge({ roastDate, portions, at: brew.brewedAt, zone, lot });
      return [{ ...brew, coffeeId, roaster, roastLevel, process, age }];
    });
    samples.set(key, made);
    return made;
  }

  return {
    grinders,
    /** Every brew that is not deleted, the latest first. */
    brews: latestFirst as readonly BrewLog[],
    brew: (id: string) => byId.get(id),
    /** The latest first, as the next. */
    ofBag: (bagId: string): readonly BrewLog[] => byBag.get(bagId) ?? [],
    ofBrewer: (brewerId: string): readonly BrewLog[] => byBrewer.get(brewerId) ?? [],
    /** A grinder's Burr & Zero Log, ready to translate readings. */
    burrs(grinderId: string) {
      const made = burrs.get(grinderId) ?? burrHistory(grinderId, events);
      burrs.set(grinderId, made);
      return made;
    },
    /** The shot whose recommendation leads to a new one, on the grinder that one is ground with. */
    previousShot: (brew: Parameters<typeof previousShot>[0]) => previousShot(brew, brews, events),
    /** The predictor for a bag, or null without a grinder or anything to go by. */
    startingGrind(target: StartingGrind): GrindPrediction | null {
      const { bag, archetype, grinderId, slowFed, lot, at } = target;
      const grinder = grinders.find(({ id }) => id === grinderId);
      if (!grinder) return null;
      const { coffeeId, coffee, roastDate, portions } = bag;
      const { roaster, roastLevel, process } = coffee;
      const age = effectiveAge({ roastDate, portions, at, zone, lot });
      return predictGrind({
        target: { coffeeId, roaster, roastLevel, process, archetype, age, slowFed },
        grinder,
        events,
        brews: samplesFor(grinder.id, archetype),
      });
    },
  };
}
export type BrewHistory = ReturnType<typeof brewHistory>;
