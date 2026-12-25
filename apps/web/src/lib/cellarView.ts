import {
  type BagStatus,
  bagStatusSchema,
  type Coffee,
  type RoastLevel,
  roastLevelSchema,
} from '@dial/shared';
import { z } from 'zod';
import { type BagFacts, compareBags, STATUS_ORDER, statusRank } from './bagFacts';
import { groupBy } from './groupBy';
import { matchesSearch, plainText } from './searchText';

/** What narrows the Beans tab (docs/spec.md, "Beans"). An empty list filters nothing. */
export const cellarFiltersSchema = z.object({
  statuses: z.array(bagStatusSchema),
  /** As `plainText` writes them, so that "Café Río" and "cafe rio" are one. */
  roasters: z.array(z.string()),
  roastLevels: z.array(roastLevelSchema),
  /** Archived coffees, and only those. */
  archived: z.boolean(),
});
export type CellarFilters = z.infer<typeof cellarFiltersSchema>;

export const NO_FILTERS: CellarFilters = {
  statuses: [],
  roasters: [],
  roastLevels: [],
  archived: false,
};

export const filterCount = ({ statuses, roasters, roastLevels, archived }: CellarFilters) =>
  statuses.length + roasters.length + roastLevels.length + (archived ? 1 : 0);

/** A coffee with its bags, as the Beans tab lists them. */
export type CoffeeGroup = {
  coffee: Coffee;
  bags: BagFacts[];
  /** Folded, unless they are what is looked for. */
  finished: BagFacts[];
};

const allows = <T>(wanted: readonly T[], value: T | null) =>
  wanted.length === 0 || (value !== null && wanted.includes(value));

/**
 * The coffees to show: those with an active bag first, then resting, frozen, finished and without
 * any, by name within each. A status asks for bags, so it leaves out a coffee that has none.
 */
export function cellarGroups(
  coffees: readonly Coffee[],
  bags: readonly BagFacts[],
  filters: CellarFilters,
  search: string,
): CoffeeGroup[] {
  const bagsOf = groupBy(bags, ({ coffee }) => coffee.id);
  const groups: (CoffeeGroup & { rank: number })[] = [];
  for (const coffee of coffees) {
    const { name, roaster, origins, tastingNotes, roastLevel, archivedAt } = coffee;
    if ((archivedAt !== null) !== filters.archived) continue;
    if (!allows(filters.roasters, roaster && plainText(roaster))) continue;
    if (!allows<RoastLevel>(filters.roastLevels, roastLevel)) continue;
    if (!matchesSearch(search, [name, roaster, ...origins, ...tastingNotes])) continue;
    const own = (bagsOf.get(coffee.id) ?? [])
      .filter(({ bag }) => allows<BagStatus>(filters.statuses, bag.status))
      .sort(compareBags);
    if (filters.statuses.length > 0 && own.length === 0) continue;
    groups.push({
      coffee,
      bags: own.filter(({ bag }) => bag.status !== 'finished'),
      finished: own.filter(({ bag }) => bag.status === 'finished'),
      rank: own[0] ? statusRank(own[0].bag.status) : STATUS_ORDER.length,
    });
  }
  const byName = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
  return groups
    .sort((a, b) => a.rank - b.rank || byName.compare(a.coffee.name, b.coffee.name))
    .map(({ rank: _, ...group }) => group);
}

export type Roaster = { key: string; name: string };

/** The roasters of the coffees given, one for each way of writing the same name. */
export function roastersOf(coffees: readonly Pick<Coffee, 'roaster'>[]): Roaster[] {
  const names = new Map<string, string>();
  for (const { roaster } of coffees)
    if (roaster && !names.has(plainText(roaster))) names.set(plainText(roaster), roaster);
  return [...names]
    .map(([key, name]) => ({ key, name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
