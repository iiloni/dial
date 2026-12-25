import type { Bag, Coffee, FreezeInterval } from '@dial/shared';
import { describe, expect, it } from 'vitest';
import { bagFacts } from './bagFacts';
import { cellarGroups, filterCount, NO_FILTERS, roastersOf } from './cellarView';

const at = Date.parse('2026-12-25T12:00:00Z');
const made = '2026-11-01T00:00:00.000Z';

const coffee = (id: string, values: Partial<Coffee> = {}): Coffee =>
  ({
    id,
    name: id,
    roaster: null,
    origins: [],
    varietals: [],
    tastingNotes: [],
    roastLevel: null,
    peakStartDays: null,
    peakEndDays: null,
    archivedAt: null,
    createdAt: made,
    ...values,
  }) as Coffee;

function bag(of: Coffee, id: string, values: Partial<Bag> = {}, portions: object[] = []) {
  const row = {
    id,
    coffeeId: of.id,
    status: 'active',
    initialWeightGrams: 250,
    remainingWeightGrams: 200,
    roastDate: null,
    openedDate: null,
    finishedAt: null,
    ...values,
  } as Bag;
  return bagFacts(row, of, portions as FreezeInterval[], { at, zone: 'UTC' });
}

describe('what follows from a bag', () => {
  it('has the days since it was opened in place of an age without a roast date', () => {
    const facts = bag(coffee('a'), '1', { openedDate: '2026-12-20' });
    expect(facts).toMatchObject({ age: null, openedDays: 5, badge: { label: 'Opened 5d' } });
  });

  it('tells beans in the freezer from thawed ones', () => {
    const portion = (id: string, weightGrams: number, thawedAt: string | null) => ({
      id,
      weightGrams,
      thawedAt,
      frozenAt: '2026-12-02T00:00:00.000Z',
    });
    const facts = bag(coffee('a'), '1', { roastDate: '2026-12-01' }, [
      portion('p1', 100, null),
      portion('p2', 50, '2026-12-10T00:00:00.000Z'),
      portion('p3', 20.5, null),
      portion('p4', 30, '2026-12-12T00:00:00.000Z'),
    ]);
    expect(facts.frozen).toBe(120.5);
    expect(facts.open.map(({ id }) => id)).toEqual(['p1', 'p3']);
    expect(facts.thawed.map(({ id }) => id)).toEqual(['p4', 'p2']);
  });
});

describe('the Beans tab', () => {
  const kenya = coffee('Kenya', {
    roaster: 'Café Río',
    roastLevel: 'light',
    tastingNotes: ['Peach'],
  });
  const brazil = coffee('Brazil', { roaster: 'cafe rio', roastLevel: 'dark' });
  const alpha = coffee('Alpha', { roaster: 'Harbor' });
  const old = coffee('Old', { archivedAt: made });
  const coffees = [alpha, old, kenya, brazil];
  const bags = [
    bag(kenya, 'k-new', { roastDate: '2026-12-10' }),
    bag(kenya, 'k-old', { roastDate: '2026-12-01' }),
    bag(kenya, 'k-undated'),
    bag(kenya, 'k-done', { status: 'finished', finishedAt: '2026-12-01T00:00:00.000Z' }),
    bag(kenya, 'k-done-last', { status: 'finished', finishedAt: '2026-12-20T00:00:00.000Z' }),
    bag(brazil, 'b', { status: 'resting' }),
  ];
  const shown = (filters: Partial<typeof NO_FILTERS> = {}, search = '') =>
    cellarGroups(coffees, bags, { ...NO_FILTERS, ...filters }, search).map(
      ({ coffee }) => coffee.id,
    );

  it('starts with coffees in use, and in each with the bag to use up', () => {
    expect(shown()).toEqual(['Kenya', 'Brazil', 'Alpha']);
    const [first] = cellarGroups(coffees, bags, NO_FILTERS, '');
    expect(first?.bags.map(({ bag }) => bag.id)).toEqual(['k-old', 'k-new', 'k-undated']);
    expect(first?.finished.map(({ bag }) => bag.id)).toEqual(['k-done-last', 'k-done']);
  });

  it('narrows by each filter, and by all of them together', () => {
    expect(shown({ statuses: ['resting'] })).toEqual(['Brazil']);
    expect(shown({ statuses: ['resting', 'finished'] })).toEqual(['Brazil', 'Kenya']);
    expect(shown({ roasters: ['cafe rio'] })).toEqual(['Kenya', 'Brazil']);
    expect(shown({ roasters: ['cafe rio'], roastLevels: ['light'] })).toEqual(['Kenya']);
    expect(shown({ archived: true })).toEqual(['Old']);
    expect(shown({ statuses: ['frozen'] })).toEqual([]);
    expect(filterCount({ ...NO_FILTERS, statuses: ['frozen'], archived: true })).toBe(2);
  });

  it('searches names, roasters and tasting notes', () => {
    expect(shown({}, 'rio')).toEqual(['Kenya', 'Brazil']);
    expect(shown({}, 'peach rio')).toEqual(['Kenya']);
    expect(shown({}, 'old')).toEqual([]);
  });

  it('has each roaster once, however it is written', () => {
    expect(roastersOf(coffees)).toEqual([
      { key: 'cafe rio', name: 'Café Río' },
      { key: 'harbor', name: 'Harbor' },
    ]);
  });
});
