import type { Bag } from './bags';
import type { Brewer } from './brewers';
import type { BrewLog, CreateBrew, UpdateBrew } from './brews';
import { firstDrinkStyle } from './brews';
import type { Coffee } from './coffees';
import { type AgedPortion, brewLot, effectiveAge } from './engine/age';
import { estimateCaffeine } from './engine/caffeine';
import { doseCost } from './engine/cost';
import { daysSinceOpened, type Instant, instantMs, localDate } from './engine/days';
import { roundTo } from './engine/rounding';
import type { Grinder } from './grinders';
import { storableText } from './text';
import {
  bagAfter,
  type Cellar,
  giveBackDose,
  takeDose,
  type WeighedBag,
  type WeighedPortion,
} from './weights';

/**
 * What a write of a brew makes of every row it changes: the brew, the bags and portions it came
 * from and comes from now, and its caffeine entry (docs/data-model.md, "What each write does").
 * The server stores exactly this, and a device shows exactly this until the server's rows arrive.
 */

/** What is read of a bag, as the server or a device has it. */
export type BrewedBag = WeighedBag &
  Pick<Bag, 'id' | 'coffeeId' | 'roastDate' | 'priceCents' | 'initialWeightGrams'>;
export type BrewedPortion = WeighedPortion & AgedPortion;

type OwnFields =
  | 'bagId'
  | 'coffeeId'
  | 'grinderId'
  | 'brewerId'
  | 'groundFrozen'
  | 'freezeIntervalId'
  | 'deductedGrams'
  | 'doseGrams'
  | 'tasteBucket'
  | 'snapshotCoffeeName'
  | 'snapshotDaysSinceOpened'
  | 'snapshotEstimatedCaffeineMg';
/** What is read of a brew before an edit of it. */
export type StoredBrew = Pick<BrewLog, OwnFields> & {
  brewedAt: Instant;
  deletedAt: Instant | null;
};

/** The rows a brew is made of. A grinder or portion that is gone is left out of the brew. */
export type BrewRows = {
  /** A bag with all its portions, and no other's. */
  cellar: (bagId: string) => Cellar<BrewedBag, BrewedPortion>;
  coffee: (
    id: string,
  ) => Pick<Coffee, 'name' | 'roaster' | 'caffeineClass' | 'customCaffeineFraction'>;
  brewer: (id: string) => Pick<Brewer, 'name' | 'archetype' | 'extractionFactorOverride'>;
  grinder: (id: string) => Pick<Grinder, 'name'> | undefined;
};

type Moment = { now: Date /** The bar's. */; zone: string };

/** What a write leaves of the rows besides the brew. */
type Others = {
  /** Every bag the brew was or is from, changed or not. */
  bags: Pick<Bag, 'id' | 'remainingWeightGrams' | 'status' | 'openedDate'>[];
  /** Every portion the brew named or names, changed or not. */
  portions: { id: string; weightGrams: number }[];
  /** What of its caffeine entry follows from the brew: all but the servings. */
  entry: {
    consumedAt: string;
    label: string;
    caffeineMg: number;
    deletedAt: string | null;
  };
};

const MAX_LABEL = 60;
const iso = (instant: Instant) => new Date(instantMs(instant)).toISOString();

/** An instant a person gave, at most now: clocks differ, and nothing was brewed tomorrow. */
export const notAfterNow = (instant: string, now: Date) =>
  iso(Math.min(instantMs(instant), now.getTime()));

/** The bags and portions around one brew, changed step by step. */
function openCellars(rows: BrewRows, zone: string) {
  const cellars = new Map<string, Cellar<BrewedBag, BrewedPortion>>();
  const named = new Set<string>();
  const at = ({ bagId, freezeIntervalId }: Pick<StoredBrew, 'bagId' | 'freezeIntervalId'>) => {
    const cellar = cellars.get(bagId) ?? rows.cellar(bagId);
    cellars.set(bagId, cellar);
    if (cellar.portions.some(({ id }) => id === freezeIntervalId)) named.add(freezeIntervalId!);
    return cellar;
  };
  return {
    at,
    giveBack: (brew: StoredBrew) => cellars.set(brew.bagId, giveBackDose(at(brew), brew)),
    take(brew: Pick<StoredBrew, 'bagId' | 'freezeIntervalId' | 'doseGrams'>) {
      const { deductedGrams, cellar } = takeDose(at(brew), brew);
      cellars.set(brew.bagId, cellar);
      return deductedGrams;
    },
    open(brew: Pick<StoredBrew, 'bagId' | 'freezeIntervalId' | 'brewedAt'>) {
      const { bag, portions } = at(brew);
      if (bag.openedDate !== null) return;
      const opened = { ...bag, openedDate: localDate(brew.brewedAt, zone) };
      cellars.set(brew.bagId, { bag: opened, portions });
    },
    result: (): Pick<Others, 'bags' | 'portions'> => ({
      bags: [...cellars.values()].map(({ bag, portions }) => ({
        id: bag.id,
        openedDate: bag.openedDate,
        ...bagAfter(bag, portions),
      })),
      portions: [...cellars.values()]
        .flatMap(({ portions }) => portions)
        .filter(({ id }) => named.has(id))
        .map(({ id, weightGrams }) => ({ id, weightGrams })),
    }),
  };
}

type Made = Pick<
  StoredBrew,
  | 'bagId'
  | 'brewerId'
  | 'grinderId'
  | 'doseGrams'
  | 'brewedAt'
  | 'groundFrozen'
  | 'freezeIntervalId'
>;

/**
 * The snapshots, each part for itself, since an edit takes only the parts again that it is about.
 * Give the bag as the write leaves it.
 */
function snapshots(
  brew: Made,
  { bag, portions }: Cellar<BrewedBag, BrewedPortion>,
  rows: BrewRows,
  zone: string,
) {
  const { brewedAt: at, doseGrams } = brew;
  return {
    coffee() {
      const { name, roaster } = rows.coffee(bag.coffeeId);
      return { coffeeId: bag.coffeeId, snapshotCoffeeName: name, snapshotRoaster: roaster };
    },
    grinder() {
      const grinder = brew.grinderId === null ? undefined : rows.grinder(brew.grinderId);
      return {
        grinderId: grinder ? brew.grinderId : null,
        snapshotGrinderName: grinder?.name ?? null,
      };
    },
    brewer() {
      const { name, archetype } = rows.brewer(brew.brewerId);
      return { archetype, snapshotBrewerName: name };
    },
    age() {
      const lot = brewLot(brew, portions);
      const age = effectiveAge({ roastDate: bag.roastDate, portions, at, zone, lot });
      return { snapshotEffectiveAgeDays: age === null ? null : roundTo(age, 2) };
    },
    opened: () => ({ snapshotDaysSinceOpened: daysSinceOpened(bag.openedDate, at, zone) }),
    cost: () => ({ snapshotCostCents: doseCost(bag, doseGrams) }),
    caffeine: () => ({
      snapshotEstimatedCaffeineMg: estimateCaffeine({
        doseGrams,
        coffee: rows.coffee(bag.coffeeId),
        brewer: rows.brewer(brew.brewerId),
      }),
    }),
  };
}

const entryOf = (
  brew: Pick<StoredBrew, 'brewedAt' | 'snapshotCoffeeName' | 'snapshotEstimatedCaffeineMg'>,
  deletedAt: Instant | null,
): Others['entry'] => ({
  consumedAt: iso(brew.brewedAt),
  // Cut inside an emoji, a text could not be stored.
  label: storableText(brew.snapshotCoffeeName.slice(0, MAX_LABEL)).trim(),
  caffeineMg: brew.snapshotEstimatedCaffeineMg,
  deletedAt: deletedAt === null ? null : iso(deletedAt),
});

/** The portion a brew names, unless its bag has no such portion (any more). */
const portionOf = (id: string | null, { portions }: Cellar<BrewedBag, BrewedPortion>) =>
  portions.some((portion) => portion.id === id) ? id : null;

/** Logs a brew. `previousBrewId` is taken as it is: the server clears one it does not have. */
export function planBrew(
  { servings, ...sent }: CreateBrew,
  rows: BrewRows,
  { now, zone }: Moment,
): Others & {
  brew: Omit<BrewLog, 'loggedBy' | 'createdAt' | 'updatedAt'>;
  servings: number;
} {
  const cellars = openCellars(rows, zone);
  const own = {
    ...sent,
    brewedAt: notAfterNow(sent.brewedAt, now),
    freezeIntervalId: portionOf(sent.freezeIntervalId, rows.cellar(sent.bagId)),
  };
  cellars.open(own);
  const deductedGrams = cellars.take(own);
  const snapshot = snapshots(own, cellars.at(own), rows, zone);
  const brewer = snapshot.brewer();
  const brew = {
    ...own,
    drinkStyle: sent.drinkStyle ?? firstDrinkStyle(brewer.archetype),
    deductedGrams,
    ...snapshot.coffee(),
    ...snapshot.grinder(),
    ...brewer,
    ...snapshot.age(),
    ...snapshot.opened(),
    ...snapshot.cost(),
    ...snapshot.caffeine(),
    deletedAt: null,
  };
  return { brew, servings, ...cellars.result(), entry: entryOf(brew, null) };
}

/** What an edit sets on a brew: what was sent, and what follows from it. */
export type BrewChanges = Partial<Omit<BrewLog, 'id' | 'loggedBy' | 'createdAt' | 'updatedAt'>>;

/**
 * Edits, deletes or restores a brew. Weight moves only when the write is about what the brew takes,
 * or when it goes or comes back, and what it took goes back first. So the same write again leaves
 * every weight as it was.
 */
export function planBrewEdit(
  before: StoredBrew,
  { deleted, ...sent }: UpdateBrew,
  rows: BrewRows,
  { now, zone }: Moment,
): Others & { brew: BrewChanges } {
  const sends = (...names: (keyof typeof sent)[]) => names.some((name) => sent[name] !== undefined);
  const deletedAt =
    deleted === undefined ? before.deletedAt : deleted ? (before.deletedAt ?? now) : null;
  const [wasThere, isThere] = [before.deletedAt === null, deletedAt === null];

  const own: StoredBrew = { ...before, ...sent, deletedAt };
  const changes: BrewChanges = { ...sent, deletedAt: deletedAt === null ? null : iso(deletedAt) };
  if (sent.brewedAt !== undefined)
    own.brewedAt = changes.brewedAt = notAfterNow(sent.brewedAt, now);
  if (sends('bagId', 'groundFrozen')) {
    // A portion of the old bag means nothing for the new one.
    const named = sends('groundFrozen') ? own.freezeIntervalId : null;
    own.freezeIntervalId = changes.freezeIntervalId = portionOf(named, rows.cellar(own.bagId));
  }

  const cellars = openCellars(rows, zone);
  // Both are part of the write, also when nothing moves.
  cellars.at(before);
  cellars.at(own);
  if (wasThere !== isThere || sends('bagId', 'doseGrams', 'groundFrozen')) {
    if (wasThere) cellars.giveBack(before);
    if (isThere && (!wasThere || sends('bagId'))) cellars.open(own);
    own.deductedGrams = changes.deductedGrams = isThere ? cellars.take(own) : 0;
  }

  const snapshot = snapshots(own, cellars.at(own), rows, zone);
  if (sends('bagId')) Object.assign(changes, snapshot.coffee());
  if (sends('grinderId')) Object.assign(changes, snapshot.grinder());
  if (sends('brewerId')) Object.assign(changes, snapshot.brewer());
  if (sends('bagId', 'brewedAt', 'groundFrozen')) Object.assign(changes, snapshot.age());
  // A deleted brew that was moved to an unopened bag has none until it is restored and opens it.
  const opensLate = !wasThere && isThere && before.snapshotDaysSinceOpened === null;
  if (sends('bagId', 'brewedAt') || opensLate) Object.assign(changes, snapshot.opened());
  if (sends('bagId', 'doseGrams')) Object.assign(changes, snapshot.cost());
  if (sends('bagId', 'brewerId', 'doseGrams')) Object.assign(changes, snapshot.caffeine());

  // They were about the old taste.
  const isRetasted = sends('tasteBucket') && sent.tasteBucket !== before.tasteBucket;
  if (isRetasted && !sends('guidedRecommendation'))
    Object.assign(changes, { guidedRecommendation: null, guidedAccepted: null });

  return {
    brew: changes,
    ...cellars.result(),
    entry: entryOf({ ...own, ...changes, brewedAt: own.brewedAt }, deletedAt),
  };
}
