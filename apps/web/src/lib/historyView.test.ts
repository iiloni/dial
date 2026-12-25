import type { Bag, BrewLog, Coffee, Grinder } from '@dial/shared';
import { expect, it } from 'vitest';
import { brewAgeText, brewFactsText, dayText } from './historyText';
import { brewDays, filterBrews, historyOptions, NO_HISTORY_FILTERS } from './historyView';

const brew = (id: string, values: Partial<BrewLog> = {}) =>
  ({
    id,
    brewedAt: '2026-12-10T08:00:00.000Z',
    coffeeId: 'kenya',
    bagId: 'bag-1',
    brewerId: 'machine',
    grinderId: 'niche',
    tasteBucket: null,
    snapshotCoffeeName: 'Kenya',
    snapshotRoaster: 'Harbor',
    snapshotBrewerName: 'Machine',
    snapshotGrinderName: 'Niche',
    ...values,
  }) as BrewLog;
const ids = (brews: readonly BrewLog[]) => brews.map(({ id }) => id);

it('allows any of the values of one filter, and asks for every filter', () => {
  const brews = [
    brew('a', { tasteBucket: 'sour' }),
    brew('b', { tasteBucket: 'balanced', brewerId: 'v60' }),
    brew('c', { coffeeId: 'brazil', grinderId: null }),
  ];
  const only = (filters: object) => ids(filterBrews(brews, { ...NO_HISTORY_FILTERS, ...filters }));
  expect(only({})).toEqual(['a', 'b', 'c']);
  expect(only({ tastes: ['sour', 'balanced'] })).toEqual(['a', 'b']);
  expect(only({ tastes: ['none'] })).toEqual(['c']);
  expect(only({ tastes: ['sour', 'none'], coffees: ['kenya'] })).toEqual(['a']);
  expect(only({ grinders: ['niche'], brewers: ['v60'] })).toEqual(['b']);
  expect(only({ bags: ['gone'] })).toEqual([]);
});

it('puts brews under the date they had at the bar', () => {
  const brews = [
    brew('a', { brewedAt: '2026-12-11T03:00:00.000Z' }),
    brew('b', { brewedAt: '2026-12-10T20:00:00.000Z' }),
    brew('c', { brewedAt: '2026-12-10T04:00:00.000Z' }),
  ];
  const shown = (zone: string) =>
    brewDays(brews, zone).map(({ date, brews }) => [date, ...ids(brews)]);
  expect(shown('UTC')).toEqual([
    ['2026-12-11', 'a'],
    ['2026-12-10', 'b', 'c'],
  ]);
  expect(shown('America/New_York')).toEqual([
    ['2026-12-10', 'a', 'b'],
    ['2026-12-09', 'c'],
  ]);
});

it('offers what was brewed with, by the names of today, and tells two of a name apart', () => {
  const coffee = (id: string, name: string, roaster: string) => ({ id, name, roaster }) as Coffee;
  const bag = (id: string, roastDate: string | null) =>
    ({ id, roastDate, openedDate: null }) as Bag;
  const rows = {
    coffees: [
      coffee('kenya', 'Kenya', 'Harbor'),
      coffee('kenya-2', 'Kenya', 'Lantern'),
      coffee('unused', 'Unused', 'Harbor'),
    ],
    bags: [bag('bag-1', '2026-12-01'), bag('bag-2', null)],
    brewers: [],
    grinders: [],
  };
  const brews = [brew('a'), brew('b', { coffeeId: 'kenya-2', bagId: 'bag-2' })];
  const options = historyOptions(brews, rows, NO_HISTORY_FILTERS, '2026-12-20');
  expect(options).toEqual({
    coffees: [
      { value: 'kenya', label: 'Kenya, Harbor' },
      { value: 'kenya-2', label: 'Kenya, Lantern' },
    ],
    bags: [
      { value: 'bag-1', label: 'Kenya, roasted Dec 1' },
      { value: 'bag-2', label: 'Kenya' },
    ],
    // Not on this device any more.
    brewers: [{ value: 'machine', label: 'Machine' }],
    grinders: [{ value: 'niche', label: 'Niche' }],
  });
});

it('tells two bags roasted on one day and two grinders of one name apart', () => {
  const bag = (id: string, values: Partial<Bag>) =>
    ({ id, roastDate: '2026-12-01', openedDate: null, purchaseDate: null, ...values }) as Bag;
  const rows = {
    coffees: [],
    bags: [
      bag('bag-1', { openedDate: '2026-12-08' }),
      bag('bag-2', { purchaseDate: '2026-12-05' }),
    ],
    brewers: [],
    grinders: [
      { id: 'niche', name: 'Mine', brand: 'Niche' },
      { id: 'df64', name: 'Mine', brand: null },
    ] as Grinder[],
  };
  const brews = [brew('a'), brew('b', { bagId: 'bag-2', grinderId: 'df64' })];
  const { bags, grinders } = historyOptions(brews, rows, NO_HISTORY_FILTERS, '2026-12-20');
  expect(bags.map(({ label }) => label)).toEqual([
    'Kenya, roasted Dec 1, opened Dec 8',
    'Kenya, roasted Dec 1, bought Dec 5',
  ]);
  expect(grinders.map(({ label }) => label)).toEqual(['Mine, Niche', 'Mine']);
});

it('offers the bags of many only under the coffees that were chosen', () => {
  const brews = Array.from({ length: 30 }, (_, index) =>
    brew(`b${index}`, { bagId: `bag-${index}`, coffeeId: index < 3 ? 'kenya' : 'brazil' }),
  );
  const rows = { coffees: [], bags: [], brewers: [], grinders: [] };
  const offered = (filters: object) =>
    historyOptions(brews, rows, { ...NO_HISTORY_FILTERS, ...filters }, '2026-12-20').bags.map(
      ({ value }) => value,
    );
  expect(offered({})).toEqual([]);
  expect(offered({ coffees: ['kenya'] })).toEqual(['bag-0', 'bag-1', 'bag-2']);
  expect(offered({ bags: ['bag-20'] })).toEqual(['bag-20']);
});

it('says the age, cost and caffeine that a brew was logged with', () => {
  const facts = {
    snapshotEffectiveAgeDays: 12.96,
    snapshotDaysSinceOpened: 5,
    snapshotCostCents: 158,
    snapshotEstimatedCaffeineMg: 188,
  };
  expect(brewFactsText(brew('a', facts), 'USD')).toBe('12d · $1.58 · 188 mg');
  expect(brewFactsText(brew('a', { ...facts, snapshotCostCents: null }), 'USD')).toBe(
    '12d · 188 mg',
  );
  expect(brewAgeText({ ...facts, snapshotEffectiveAgeDays: null })).toBe('Opened 5d');
  expect(brewAgeText({ snapshotEffectiveAgeDays: null, snapshotDaysSinceOpened: null })).toBeNull();
  expect(dayText('2026-12-19', '2026-12-20')).toBe('Yesterday');
  expect(dayText('2026-12-03', '2026-12-20')).toBe('Dec 3');
});
