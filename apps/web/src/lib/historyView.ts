import {
  type Bag,
  type Brewer,
  type BrewLog,
  type Coffee,
  type Grinder,
  idSchema,
  tasteBucketSchema,
} from '@dial/shared';
import { localDate } from '@dial/shared/engine/days';
import { z } from 'zod';
import { dateText } from './cellarText';

/** The tastes, and `none` for a brew that nobody has said it of. */
const tasteFilterSchema = z.enum([...tasteBucketSchema.options, 'none']);
export type TasteFilter = z.infer<typeof tasteFilterSchema>;

/** What narrows the History tab (docs/spec.md, "History"). An empty list filters nothing. */
export const historyFiltersSchema = z.object({
  coffees: z.array(idSchema),
  bags: z.array(idSchema),
  brewers: z.array(idSchema),
  grinders: z.array(idSchema),
  tastes: z.array(tasteFilterSchema),
});
export type HistoryFilters = z.infer<typeof historyFiltersSchema>;

export const NO_HISTORY_FILTERS: HistoryFilters = {
  coffees: [],
  bags: [],
  brewers: [],
  grinders: [],
  tastes: [],
};

export const historyFilterCount = (filters: HistoryFilters) =>
  Object.values(filters).reduce((count, chosen) => count + chosen.length, 0);

/** Those that every filter allows, in their order. */
export function filterBrews(brews: readonly BrewLog[], filters: HistoryFilters) {
  if (historyFilterCount(filters) === 0) return brews;
  const allows = <T>(wanted: readonly T[]) => {
    const set = new Set(wanted);
    return (value: T | null) => set.size === 0 || (value !== null && set.has(value));
  };
  const coffee = allows(filters.coffees);
  const bag = allows(filters.bags);
  const brewer = allows(filters.brewers);
  const grinder = allows(filters.grinders);
  const taste = allows(filters.tastes);
  return brews.filter(
    (brew) =>
      coffee(brew.coffeeId) &&
      bag(brew.bagId) &&
      brewer(brew.brewerId) &&
      grinder(brew.grinderId) &&
      taste(brew.tasteBucket ?? 'none'),
  );
}

export type BrewDay = { date: string; brews: BrewLog[] };

/** Brews that are newest first, under the date each had in the bar's zone. */
export function brewDays(brews: readonly BrewLog[], zone: string): BrewDay[] {
  const days: BrewDay[] = [];
  for (const brew of brews) {
    const date = localDate(brew.brewedAt, zone);
    const last = days.at(-1);
    if (last?.date === date) last.brews.push(brew);
    else days.push({ date, brews: [brew] });
  }
  return days;
}

export type FilterOption = { value: string; label: string };
export type HistoryOptions = Record<'coffees' | 'bags' | 'brewers' | 'grinders', FilterOption[]>;

/** From this many bags on, only those of the coffees that were chosen are offered. */
const MANY_BAGS = 12;

/** Each label once: what has the name of another gets what tells them apart. */
function told(options: (FilterOption & { more: string | null })[]): FilterOption[] {
  const uses = new Map<string, number>();
  for (const { label } of options) uses.set(label, (uses.get(label) ?? 0) + 1);
  return options.map(({ value, label, more }) => ({
    value,
    label: more && (uses.get(label) ?? 0) > 1 ? `${label}, ${more}` : label,
  }));
}

/**
 * What can be filtered by: whatever a brew was made with, the last used first. They are the things
 * as they are now, by their names of today; the brews below keep the names they were logged with.
 */
export function historyOptions(
  brews: readonly BrewLog[],
  rows: {
    coffees: readonly Coffee[];
    bags: readonly Bag[];
    brewers: readonly Brewer[];
    grinders: readonly Grinder[];
  },
  filters: HistoryFilters,
  today: string,
): HistoryOptions {
  const firsts = {
    coffees: new Map<string, BrewLog>(),
    bags: new Map<string, BrewLog>(),
    brewers: new Map<string, BrewLog>(),
    grinders: new Map<string, BrewLog>(),
  };
  const note = (map: Map<string, BrewLog>, id: string | null, brew: BrewLog) => {
    if (id !== null && !map.has(id)) map.set(id, brew);
  };
  for (const brew of brews) {
    note(firsts.coffees, brew.coffeeId, brew);
    note(firsts.bags, brew.bagId, brew);
    note(firsts.brewers, brew.brewerId, brew);
    note(firsts.grinders, brew.grinderId, brew);
  }
  const byId = <T extends { id: string }>(all: readonly T[]) =>
    new Map(all.map((row) => [row.id, row]));
  const coffees = byId(rows.coffees);
  const bags = byId(rows.bags);
  const brewers = byId(rows.brewers);
  const grinders = byId(rows.grinders);

  /** The first date it has says which bag it is, and the next one which of two with the same. */
  const bagOption = (id: string, brew: BrewLog) => {
    const bag = bags.get(id);
    const name = coffees.get(brew.coffeeId)?.name ?? brew.snapshotCoffeeName;
    const dates = [
      bag?.roastDate && `roasted ${dateText(bag.roastDate, today)}`,
      bag?.openedDate && `opened ${dateText(bag.openedDate, today)}`,
      bag?.purchaseDate && `bought ${dateText(bag.purchaseDate, today)}`,
    ].filter((date) => !!date);
    const [first, ...others] = dates;
    return {
      value: id,
      label: first ? `${name}, ${first}` : name,
      more: others.join(', ') || null,
    };
  };
  const offered = [...firsts.bags].filter(
    ([id, { coffeeId }]) =>
      firsts.bags.size < MANY_BAGS ||
      filters.coffees.includes(coffeeId) ||
      filters.bags.includes(id),
  );
  return {
    coffees: told(
      [...firsts.coffees].map(([value, brew]) => {
        const coffee = coffees.get(value);
        return {
          value,
          label: coffee?.name ?? brew.snapshotCoffeeName,
          more: coffee ? coffee.roaster : brew.snapshotRoaster,
        };
      }),
    ),
    bags: told(offered.map(([id, brew]) => bagOption(id, brew))),
    brewers: [...firsts.brewers].map(([value, brew]) => ({
      value,
      label: brewers.get(value)?.name ?? brew.snapshotBrewerName,
    })),
    grinders: told(
      [...firsts.grinders].map(([value, brew]) => ({
        value,
        label: grinders.get(value)?.name ?? brew.snapshotGrinderName ?? 'Grinder',
        more: grinders.get(value)?.brand ?? null,
      })),
    ),
  };
}
