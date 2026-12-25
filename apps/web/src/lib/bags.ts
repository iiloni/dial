import {
  type BagWeights,
  bagAfter,
  bagWithout,
  type CreateBag,
  createBagSchema,
  type FreezeInterval,
  freezeFromCounter,
  freezeSchema,
  movePortion,
  splitPortion,
  thawPartSchema,
  type UpdateBag,
  type UpdateFreezeInterval,
  updateBagSchema,
  updateFreezeIntervalSchema,
} from '@dial/shared';
import { eq, useLiveQuery } from '@tanstack/react-db';
import { uuidv7 } from 'uuidv7';
import { forgetInBrews, refuseWhileBrewed, removeBrewsOf } from './brewRefs';
import { write } from './collections';
import { sinceFlag } from './flags';
import { type New, newRow } from './newRow';
import { bags } from './synced/bags';
import { freezeIntervals } from './synced/freezeIntervals';

/**
 * Bags and their frozen portions. A freeze or thaw is one request about a portion, and what it
 * makes of the bag is predicted with the functions the server uses (`weights.ts` in
 * `@dial/shared`), so that it shows the same offline. `lib/cellar.ts` on the server is the other
 * half of this file.
 */

/** Every bag, whatever its status, newest first. */
export function useBags() {
  const { data, isLoading } = useLiveQuery((q) =>
    q.from({ bag: bags }).orderBy(({ bag }) => bag.id, 'desc'),
  );
  return { bags: data, isLoading };
}

/** One bag. Undefined when there is none, or none yet while it is loading. */
export function useBag(id: string) {
  const { data, isLoading } = useLiveQuery(
    (q) => q.from({ bag: bags }).where(({ bag }) => eq(bag.id, id)),
    [id],
  );
  return { bag: data?.[0], isLoading };
}

/** The frozen portions of every bag, thawed and empty ones too, in the order they were frozen. */
export function useFreezeIntervals() {
  const { data, isLoading } = useLiveQuery((q) =>
    q
      .from({ portion: freezeIntervals })
      .orderBy(({ portion }) => portion.frozenAt)
      .orderBy(({ portion }) => portion.id),
  );
  return { freezeIntervals: data, isLoading };
}

const portionsOf = (bagId: string) =>
  [...freezeIntervals.values()].filter((portion) => portion.bagId === bagId);

/** A bag and its portions as this device has them, unsent changes included. */
export function cellarOf(bagId: string) {
  const bag = bags.get(bagId);
  if (!bag) throw new Error('That bag is not on this device.');
  return { bag, portions: portionsOf(bagId) };
}

function cellarAround(portionId: string) {
  const portion = freezeIntervals.get(portionId);
  if (!portion) throw new Error('That portion is not on this device.');
  return { ...cellarOf(portion.bagId), portion };
}

const setBag = (id: string, weights: BagWeights) =>
  bags.update(id, (draft) => {
    Object.assign(draft, weights);
  });

/** Returns the id of the new bag. */
export function addBag(values: New<typeof createBagSchema>) {
  const bag: CreateBag = createBagSchema.parse({ ...values, id: uuidv7() });
  const { remainingWeightGrams = bag.initialWeightGrams } = bag;
  const added = { ...bag, remainingWeightGrams, finishedAt: null };
  write(() => bags.insert({ ...added, ...bagAfter(added, []), ...newRow() }));
  return bag.id;
}

/**
 * Any change to the bag itself: Open and its Undo (`openedDate`), Adjust weight
 * (`remainingWeightGrams`), Finish bag and Reopen (`finished`), and what its form has.
 */
export function updateBag(id: string, values: UpdateBag) {
  const { finished, ...changes } = updateBagSchema.parse(values);
  const { bag, portions } = cellarOf(id);
  const finishedAt = finished === undefined ? bag.finishedAt : sinceFlag(finished, bag.finishedAt);
  const weights = bagAfter({ ...bag, ...changes, finishedAt }, portions);
  return write(() =>
    bags.update(id, (draft) => {
      Object.assign(draft, changes, { finishedAt }, weights);
    }),
  );
}

/** Its portions and deleted brews go with it. Offer it only when `hasBrews` finds no others. */
export function deleteBag(id: string) {
  refuseWhileBrewed('bagId', id);
  return write((predict) => {
    bags.delete(id);
    predict(() => {
      for (const portion of portionsOf(id)) freezeIntervals.delete(portion.id);
      removeBrewsOf('bagId', id);
    });
  });
}

/**
 * Freezes some of what is on the counter, or all of it without a weight. Returns the id of the
 * portion, or null when there is nothing to freeze.
 */
export function freezeBag(
  bagId: string,
  { weightGrams, note }: { weightGrams?: number; note?: string | null } = {},
) {
  const { createdAt, updatedAt } = newRow();
  const freeze = freezeSchema.parse({
    id: uuidv7(),
    bagId,
    frozenAt: createdAt,
    weightGrams,
    note,
  });
  const { bag, portions } = cellarOf(bagId);
  const frozen = freezeFromCounter(bag, portions, freeze.weightGrams);
  if (!frozen) return null;
  write((predict) => {
    freezeIntervals.insert({
      ...freeze,
      ...frozen.portion,
      thawedAt: null,
      thawShare: null,
      createdAt,
      updatedAt,
      asked: { weightGrams: freeze.weightGrams },
    });
    predict(() => setBag(bagId, frozen.bag));
  });
  return freeze.id;
}

/** Now, or when the portion was frozen if the device that did that has a clock ahead of this one. */
function thawTime({ frozenAt }: Pick<FreezeInterval, 'frozenAt'>) {
  const now = new Date().toISOString();
  return now < frozenAt ? frozenAt : now;
}

/**
 * Thaws a portion, or some of it as a portion of its own. Returns the id of the one that is thawed
 * now, which `refreezePortion` undoes, or null when it already was or holds nothing to split.
 */
export function thawPortion(id: string, weightGrams?: number) {
  const { bag, portions, portion } = cellarAround(id);
  if (portion.thawedAt !== null) return null;
  const { frozenAt } = portion;
  const thawedAt = thawTime(portion);
  const part =
    weightGrams === undefined
      ? null
      : thawPartSchema.parse({ id: uuidv7(), splitFrom: id, thawedAt, weightGrams });
  // An empty one stays open, for the beans of a brew that is undone.
  if (part && portion.weightGrams === 0) return null;
  if (!part || part.weightGrams >= portion.weightGrams) {
    updatePortion(id, { frozenAt, thawedAt });
    return id;
  }
  const thawed = splitPortion(bag, portions, portion, part.weightGrams);
  if (!thawed) return null;
  write((predict) => {
    freezeIntervals.insert({
      ...thawed.portion,
      id: part.id,
      bagId: bag.id,
      frozenAt,
      thawedAt,
      note: portion.note,
      ...newRow(),
      asked: { splitFrom: id, weightGrams: part.weightGrams },
    });
    predict(() => {
      freezeIntervals.update(id, (draft) => {
        Object.assign(draft, thawed.from);
      });
      setBag(bag.id, thawed.bag);
    });
  });
  return part.id;
}

/** Undoes a thaw: puts the beans back in the freezer, as far as the counter still has them. */
export function refreezePortion(id: string) {
  const { frozenAt } = cellarAround(id).portion;
  return updatePortion(id, { frozenAt, thawedAt: null });
}

/** Corrects a portion's dates or note. Setting or clearing `thawedAt` thaws or refreezes it. */
export function updatePortion(id: string, values: UpdateFreezeInterval) {
  const changes = updateFreezeIntervalSchema.parse(values);
  const { bag, portions, portion } = cellarAround(id);
  const { thawedAt = portion.thawedAt } = changes;
  const moved = movePortion(bag, portions, portion, thawedAt === null ? 'freezer' : 'counter');
  return write((predict) => {
    freezeIntervals.update(id, (draft) => {
      Object.assign(draft, changes, moved.portion);
    });
    // Correcting a date moves nothing, and so changes nothing of the bag.
    if ((portion.thawedAt === null) !== (thawedAt === null))
      predict(() => setBag(bag.id, moved.bag));
  });
}

/** Undoes a freeze: the beans of an open portion go back on the counter. */
export function deletePortion(id: string) {
  const { bag, portions, portion } = cellarAround(id);
  return write((predict) => {
    freezeIntervals.delete(id);
    predict(() => {
      setBag(bag.id, bagWithout(bag, portions, portion));
      forgetInBrews('freezeIntervalId', id);
    });
  });
}
