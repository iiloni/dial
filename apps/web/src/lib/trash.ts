import type { BrewLog, CaffeineEntry } from '@dial/shared';
import { localDate } from '@dial/shared/engine/days';

/** Something in the Trash. What was drunk of a brew goes and comes back with the brew. */
export type Trashed = { id: string; deletedAt: string } & (
  | { kind: 'brew'; brew: BrewLog }
  | { kind: 'drink'; drink: CaffeineEntry }
);

/** Every deleted brew and drink from outside, the last deleted first. */
export function trashed(
  brews: readonly BrewLog[],
  drinks: readonly CaffeineEntry[],
): readonly Trashed[] {
  const all: Trashed[] = [];
  for (const brew of brews)
    if (brew.deletedAt !== null)
      all.push({ kind: 'brew', id: brew.id, deletedAt: brew.deletedAt, brew });
  for (const drink of drinks)
    if (drink.deletedAt !== null && drink.source !== 'brew')
      all.push({ kind: 'drink', id: drink.id, deletedAt: drink.deletedAt, drink });
  return all.sort((a, b) => (a.deletedAt + a.id < b.deletedAt + b.id ? 1 : -1));
}

export type TrashDay = { date: string; items: Trashed[] };

/** By the day they were deleted on, in the bar's zone. */
export function trashDays(items: readonly Trashed[], zone: string) {
  const days: TrashDay[] = [];
  for (const item of items) {
    const date = localDate(item.deletedAt, zone);
    const last = days.at(-1);
    if (last?.date === date) last.items.push(item);
    else days.push({ date, items: [item] });
  }
  return days;
}
