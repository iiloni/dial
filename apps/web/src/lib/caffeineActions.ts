import type { CaffeineEntry, CaffeinePreset, UpdateCaffeineEntry } from '@dial/shared';
import {
  addCaffeineEntry,
  deleteCaffeineEntry,
  restoreCaffeineEntry,
  updateCaffeineEntry,
} from './caffeine';
import { mgText } from './caffeineText';
import { haptics } from './haptics';
import { caffeineEntries } from './synced/caffeineEntries';
import { undoToast } from './undoToast';

/** What a person does to their drinks, each with its toast and Undo. */

export type NewDrink = {
  source: 'preset' | 'custom';
  label: string;
  caffeineMg: number;
  servings?: number;
  /** In epoch milliseconds. Left out, it is drunk now. */
  at?: number;
};

/** Logs a drink from outside. */
export function addDrink({ at = Date.now(), servings = 1, ...drink }: NewDrink) {
  const id = addCaffeineEntry({ ...drink, servings, consumedAt: new Date(at).toISOString() });
  haptics.success();
  // Each has a toast of its own: two teas in a row can both be undone.
  undoToast(
    `caffeine-${id}`,
    `Added ${drink.label}, ${mgText(drink.caffeineMg * servings)}`,
    () => {
      if (caffeineEntries.get(id)?.deletedAt === null) deleteCaffeineEntry(id);
    },
  );
}

/** One tap on a preset: one of it, now. */
export const drinkPreset = ({ label, caffeineMg }: CaffeinePreset) =>
  addDrink({ source: 'preset', label, caffeineMg });

export type DrinkChanges = Omit<UpdateCaffeineEntry, 'deleted'>;

/** Changes the fields that differ from the entry as it was when it was opened. */
export function changeDrink(entry: CaffeineEntry, wanted: DrinkChanges) {
  const fields = (Object.keys(wanted) as (keyof DrinkChanges)[]).filter(
    (field) => wanted[field] !== undefined && wanted[field] !== entry[field],
  );
  if (fields.length === 0 || !caffeineEntries.has(entry.id)) return;
  const only = (from: DrinkChanges): DrinkChanges =>
    Object.fromEntries(fields.map((field) => [field, from[field]]));
  updateCaffeineEntry(entry.id, only(wanted));
  haptics.success();
  undoToast(`caffeine-${entry.id}`, `Changed ${wanted.label ?? entry.label}`, () => {
    if (caffeineEntries.has(entry.id)) updateCaffeineEntry(entry.id, only(entry));
  });
}

/** Takes a drink from outside away. A brew's goes with its brew. */
export function removeDrink({ id, label }: CaffeineEntry) {
  if (!caffeineEntries.has(id)) return;
  deleteCaffeineEntry(id);
  haptics.warning();
  undoToast(`caffeine-${id}`, `Deleted ${label}`, () => {
    if (caffeineEntries.has(id)) restoreCaffeineEntry(id);
  });
}

/** Brings a drink from outside back from the Trash. */
export function bringBackDrink(id: string) {
  const drink = caffeineEntries.get(id);
  if (!drink || drink.deletedAt === null) return;
  restoreCaffeineEntry(id);
  haptics.success();
  undoToast(`caffeine-${id}`, `Restored ${drink.label}`, () => {
    if (caffeineEntries.get(id)?.deletedAt === null) deleteCaffeineEntry(id);
  });
}
