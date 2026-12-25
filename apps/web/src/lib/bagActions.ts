import { deviceTimeZone, FALLBACK_TIME_ZONE, frozenWeight } from '@dial/shared';
import { localDate } from '@dial/shared/engine/days';
import { roundTo } from '@dial/shared/engine/rounding';
import { toast } from 'sonner';
import {
  addBag,
  deleteBag,
  deletePortion,
  freezeBag,
  refreezePortion,
  thawPortion,
  updateBag,
} from './bags';
import { hasBrews } from './brewRefs';
import { openCellarSheet } from './cellarSheets';
import { beansText, gramsText } from './cellarText';
import { addCoffee, deleteCoffee, updateCoffee } from './coffees';
import { closeDetail, openedDetail } from './detailView';
import { haptics } from './haptics';
import type { New } from './newRow';
import { bags } from './synced/bags';
import { bars } from './synced/bars';
import { coffees } from './synced/coffees';
import { freezeIntervals } from './synced/freezeIntervals';

/**
 * What one tap does to a bag or a coffee, wherever it is pressed: it is done at once, a toast says
 * what came of it, and its Undo takes it back. Deleting has no Undo, so `CellarSheets` asks first.
 *
 * Each Undo looks at the rows as they are by then. A freeze or a brew that came in between, from
 * another device too, keeps its beans.
 */

/** Long enough to find Undo with a scoop in the other hand. */
const UNDO_MS = 8000;

/** One toast for each bag or other row, so that only what was done to it last can be undone. */
export function offerUndo(id: string, said: string, undo: () => void) {
  toast(said, {
    id: `cellar-${id}`,
    duration: UNDO_MS,
    action: {
      label: 'Undo',
      onClick: () => {
        haptics.selection();
        undo();
      },
    },
  });
}

const nameOf = (bagId: string) => coffees.get(bags.get(bagId)?.coffeeId ?? '')?.name ?? 'the bag';

const frozenIn = (bagId: string) =>
  frozenWeight([...freezeIntervals.values()].filter((portion) => portion.bagId === bagId));

/** What a bag has now: "150 g + 100 g frozen". */
const whatIsLeft = (bagId: string) =>
  beansText(bags.get(bagId)?.remainingWeightGrams ?? 0, frozenIn(bagId));

/** Today in the bar's zone. */
function today() {
  const zone = [...bars.values()][0]?.timeZone ?? deviceTimeZone() ?? FALLBACK_TIME_ZONE;
  return localDate(Date.now(), zone);
}

/** Starts using a bag. */
export function openBag(id: string) {
  updateBag(id, { openedDate: today() });
  haptics.success();
  offerUndo(id, `Opened ${nameOf(id)}`, () => {
    if (bags.has(id)) updateBag(id, { openedDate: null });
  });
}

/** Sets the counter to what the scale says. */
export function adjustWeight(id: string, grams: number) {
  const before = bags.get(id)?.remainingWeightGrams;
  if (before === undefined || before === grams) return;
  updateBag(id, { remainingWeightGrams: grams });
  haptics.success();
  offerUndo(id, `${nameOf(id)}: now ${whatIsLeft(id)}`, () => {
    const now = bags.get(id)?.remainingWeightGrams;
    // By the difference, so that beans moved or brewed since stay so.
    if (now !== undefined)
      updateBag(id, { remainingWeightGrams: Math.max(0, roundTo(now + before - grams, 1)) });
  });
}

/** Freezes some of what is on the counter, or all of it without a weight. */
export function freeze(id: string, grams?: number, note?: string | null) {
  const portion = freezeBag(id, { weightGrams: grams, note });
  if (!portion) return;
  const { weightGrams = 0 } = freezeIntervals.get(portion) ?? {};
  haptics.success();
  offerUndo(id, `Froze ${gramsText(weightGrams)}: ${whatIsLeft(id)}`, () => {
    // One that was thawed since is on the counter already.
    if (freezeIntervals.get(portion)?.thawedAt === null) deletePortion(portion);
  });
}

/** Thaws a portion, or some of it. */
export function thaw(portionId: string, grams?: number) {
  const id = freezeIntervals.get(portionId)?.bagId;
  const thawed = id && thawPortion(portionId, grams);
  if (!thawed) return;
  const { weightGrams = 0 } = freezeIntervals.get(thawed) ?? {};
  haptics.success();
  offerUndo(id, `Thawed ${gramsText(weightGrams)}: ${whatIsLeft(id)}`, () => {
    if (freezeIntervals.get(thawed)?.thawedAt) refreezePortion(thawed);
  });
}

/** Takes a bag off the Bar. With beans left in its freezer, it says so first. */
export function finishBag(id: string) {
  if (frozenIn(id) > 0) openCellarSheet({ kind: 'finish', id });
  else finishNow(id);
}

/** The same, once that has been said. */
export function finishNow(id: string) {
  updateBag(id, { finished: true });
  haptics.success();
  offerUndo(id, `Finished ${nameOf(id)}`, () => {
    if (bags.has(id)) updateBag(id, { finished: false });
  });
}

/**
 * Brings a finished bag back as it was. There is no Undo: it would have to say when the bag was
 * finished, which only the server does. Finishing it again is as far away.
 */
export function reopenBag(id: string) {
  updateBag(id, { finished: false });
  haptics.success();
  toast(`Reopened ${nameOf(id)}: ${whatIsLeft(id)}`, { id: `cellar-${id}`, action: undefined });
}

/** Adds a bag, and its coffee before it where that is new. */
export function addNewBag(
  coffee: string | New<typeof import('@dial/shared').createCoffeeSchema>,
  bag: Omit<New<typeof import('@dial/shared').createBagSchema>, 'coffeeId'>,
) {
  const isNew = typeof coffee !== 'string';
  const coffeeId = isNew ? addCoffee(coffee) : coffee;
  const id = addBag({ ...bag, coffeeId });
  haptics.success();
  offerUndo(id, `Added ${nameOf(id)}, ${gramsText(bag.initialWeightGrams)}`, () => {
    // Something was brewed from it meanwhile, so it stays.
    if (hasBrews('bagId', id)) return;
    if (bags.has(id)) {
      closeIfOpen(id);
      deleteBag(id);
    }
    const others = [...bags.values()].some((each) => each.coffeeId === coffeeId);
    if (!isNew || others || !coffees.has(coffeeId)) return;
    closeIfOpen(coffeeId);
    deleteCoffee(coffeeId);
  });
  return id;
}

/** Hides a coffee from the lists that bags and brews pick from. Its bags stay. */
export function archiveCoffee(id: string, archived: boolean) {
  const { name = 'the coffee' } = coffees.get(id) ?? {};
  updateCoffee(id, { archived });
  haptics.success();
  offerUndo(id, archived ? `Archived ${name}` : `${name} is back in the Cellar`, () => {
    if (coffees.has(id)) updateCoffee(id, { archived: !archived });
  });
}

/** For good, once it has been asked. */
export function removeBag(id: string) {
  // One that arrived while this was being asked. The bag's view then says so.
  if (hasBrews('bagId', id)) return;
  closeIfOpen(id);
  toast.dismiss(`cellar-${id}`);
  deleteBag(id);
}

/** The same for a coffee, which has no bags left. */
export function removeCoffee(id: string) {
  closeIfOpen(id);
  toast.dismiss(`cellar-${id}`);
  deleteCoffee(id);
}

/** The view of what is about to go closes first. */
export function closeIfOpen(id: string) {
  if (openedDetail.get()?.id === id) closeDetail();
}
