import type { Bag, Brewer } from '@dial/shared';
import { describe, expect, it } from 'vitest';
import { barOrder, brewerFor, brewToStart } from './barOrder';

const bag = (
  id: string,
  status: Bag['status'] = 'active',
  openedDate: string | null = null,
  roastDate: string | null = null,
) => ({ id, status, openedDate, roastDate });
const brewer = (
  id: string,
  archetype: Brewer['archetype'] = 'pour_over',
  values: Partial<Brewer> = {},
) => ({
  id,
  archetype,
  isDefaultForArchetype: false,
  archivedAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  ...values,
});
const brew = (bagId: string, brewerId = 'v60') => ({ bagId, brewerId });
const gone = { archivedAt: '2026-12-01T00:00:00.000Z' };

it('puts the bag brewed last first, then those without a brew by when they were opened', () => {
  const bags = [
    bag('old', 'active', '2026-12-01'),
    bag('undated'),
    bag('new', 'active', '2026-12-20'),
    bag('before', 'active', '2026-12-24'),
    bag('last', 'active', '2026-11-01'),
  ];
  const order = barOrder([brew('last'), brew('before'), brew('last')]);
  expect(bags.sort(order).map(({ id }) => id)).toEqual(['last', 'before', 'new', 'old', 'undated']);
});

describe('the brewer for a bag', () => {
  const idOf = (...given: Parameters<typeof brewerFor>) => brewerFor(...given)?.id ?? null;

  it('is the one used with it last that is still in use', () => {
    const brewers = [brewer('v60'), brewer('press'), brewer('moka', 'stovetop', gone)];
    expect(idOf([brew('a', 'moka'), brew('a', 'press'), brew('a', 'v60')], brewers)).toBe('press');
  });

  it('is a default for a new bag: of espresso, then of the others in their order', () => {
    const marked = { isDefaultForArchetype: true };
    const brewers = [
      brewer('oldest', 'custom'),
      brewer('press', 'immersion', marked),
      brewer('v60', 'pour_over', marked),
    ];
    expect(idOf([], brewers)).toBe('v60');
    expect(idOf([], [...brewers, brewer('machine', 'espresso', marked)])).toBe('machine');
    expect(idOf([], [...brewers, brewer('sold', 'espresso', { ...marked, ...gone })])).toBe('v60');
  });

  it('is the oldest without a default, and none when all are archived', () => {
    const later = { createdAt: '2026-02-01T00:00:00.000Z' };
    expect(idOf([], [brewer('a', 'espresso', later), brewer('b')])).toBe('b');
    expect(idOf([], [brewer('a', 'espresso', gone)])).toBeNull();
  });
});

describe("what the dock's Brew starts with", () => {
  const brewers = [
    brewer('v60'),
    brewer('press', 'immersion', { createdAt: '2026-02-01T00:00:00.000Z' }),
    brewer('sold', 'espresso', gone),
  ];

  it('is the latest brew whose bag and brewer are in use', () => {
    const bags = [bag('done', 'finished'), bag('open'), bag('jar', 'frozen')];
    const brews = [brew('done'), brew('open', 'sold'), brew('jar', 'press'), brew('open')];
    expect(brewToStart(bags, brewers, brews)).toEqual({ bag: 'jar', brewer: 'press' });
  });

  it('is the first bag on the page otherwise: open, then unopened, then frozen', () => {
    const jar = bag('jar', 'frozen');
    const resting = bag('resting', 'resting');
    const open = [bag('old', 'active', '2026-12-01'), bag('new', 'active', '2026-12-20')];
    const first = (...bags: ReturnType<typeof bag>[]) => brewToStart(bags, brewers, []).bag;
    expect(first(jar, resting, ...open)).toBe('new');
    expect(first(jar, resting)).toBe('resting');
    // As the page lists them: the one to use up is first, however late it was added.
    const [young, old] = ['2026-12-20', '2026-12-01'].map((roasted) =>
      bag(roasted, 'resting', null, roasted),
    );
    expect(first(resting, young as typeof jar, old as typeof jar)).toBe('2026-12-01');
    expect(first(jar)).toBe('jar');
    expect(brewToStart([jar], brewers, [])).toEqual({ bag: 'jar', brewer: 'v60' });
  });

  it('names only what there is', () => {
    expect(brewToStart([bag('open')], [], [])).toEqual({ bag: 'open' });
    expect(brewToStart([bag('done', 'finished')], brewers, [brew('done')])).toEqual({});
  });
});
