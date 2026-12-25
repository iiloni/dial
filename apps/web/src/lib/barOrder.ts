import { type Archetype, archetypeSchema, type Bag, type Brewer } from '@dial/shared';
import type { BrewSearch } from './brewSearch';

/** What the Bar puts first, and what Brew starts with (docs/spec.md, "Bar"). */

type Made = { bagId: string; brewerId: string };
type OnBar = Pick<Bag, 'id' | 'status' | 'openedDate' | 'roastDate'>;
type Used = Pick<Brewer, 'id' | 'archetype' | 'isDefaultForArchetype' | 'archivedAt' | 'createdAt'>;

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Bags in the order of the Bar: the one brewed last first, then those without a brew by when they were
 * opened, the last first. `brews` are not deleted, the latest first.
 */
export function barOrder(brews: readonly Made[]) {
  const place = new Map<string, number>();
  for (const { bagId } of brews) if (!place.has(bagId)) place.set(bagId, place.size);
  const placeOf = (id: string) => place.get(id) ?? place.size;
  return (a: OnBar, b: OnBar) =>
    placeOf(a.id) - placeOf(b.id) ||
    byText(b.openedDate ?? '', a.openedDate ?? '') ||
    byText(b.id, a.id);
}

/** Unopened bags: the oldest roast first, which is the one to use up. Undated ones follow. */
export const byRoast = (a: Pick<OnBar, 'id' | 'roastDate'>, b: Pick<OnBar, 'id' | 'roastDate'>) =>
  byText(a.roastDate ?? '~', b.roastDate ?? '~') || byText(a.id, b.id);

/**
 * The brewer for a bag it was not chosen for: the one last used with it, else the default of the
 * first archetype that has one, else the oldest. Never an archived one. `ofBag` are the bag's brews,
 * the latest first.
 */
export function brewerFor<B extends Used>(ofBag: readonly Made[], brewers: readonly B[]) {
  const usable = brewers
    .filter(({ archivedAt }) => archivedAt === null)
    .sort((a, b) => byText(a.createdAt + a.id, b.createdAt + b.id));
  const byId = new Map(usable.map((brewer) => [brewer.id, brewer]));
  for (const { brewerId } of ofBag) {
    const last = byId.get(brewerId);
    if (last) return last;
  }
  const marked = (archetype: Archetype) =>
    usable.find((brewer) => brewer.isDefaultForArchetype && brewer.archetype === archetype);
  for (const archetype of archetypeSchema.options) {
    const own = marked(archetype);
    if (own) return own;
  }
  return usable[0] ?? null;
}

/** The order of the page: what is on the counter, what could be opened, and the freezer. */
const PAGE_ORDER = ['active', 'resting', 'frozen'] as const;

/**
 * What the dock's Brew starts with: the latest brew again, if its bag and brewer are still in use, else
 * the first bag on the page. Empty without a bag, and without a brewer only the bag.
 */
export function brewToStart(
  bags: readonly OnBar[],
  brewers: readonly Used[],
  brews: readonly Made[],
): BrewSearch {
  const inUse = new Set(bags.filter(({ status }) => status !== 'finished').map(({ id }) => id));
  const usable = new Set(
    brewers.filter(({ archivedAt }) => archivedAt === null).map(({ id }) => id),
  );
  const latest = brews.find(({ bagId, brewerId }) => inUse.has(bagId) && usable.has(brewerId));
  if (latest) return { bag: latest.bagId, brewer: latest.brewerId };
  const order = barOrder(brews);
  for (const status of PAGE_ORDER) {
    const [first] = bags
      .filter((bag) => bag.status === status)
      .sort(status === 'resting' ? byRoast : order);
    if (!first) continue;
    const brewer = brewerFor(
      brews.filter(({ bagId }) => bagId === first.id),
      brewers,
    );
    return { bag: first.id, ...(brewer && { brewer: brewer.id }) };
  }
  return {};
}
