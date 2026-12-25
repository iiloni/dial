import type { Bag, Brewer, BrewLog, Coffee } from '@dial/shared';
import { brewHistory } from '@dial/shared/engine/history';
import { expect, it } from 'vitest';
import { bagFacts, historyBag } from './bagFacts';
import { barView } from './barView';

const at = '2026-12-25T12:00:00.000Z';

const bag = (id: string, values: Partial<Bag> = {}) =>
  bagFacts(
    {
      id,
      coffeeId: 'kenya',
      status: 'active',
      initialWeightGrams: 250,
      remainingWeightGrams: 200,
      priceCents: null,
      roastDate: '2026-12-10',
      openedDate: '2026-12-15',
      finishedAt: null,
      ...values,
    } as Bag,
    { id: 'kenya', name: 'Kenya', roaster: null, roastLevel: 'light', process: null } as Coffee,
    [],
    { at, zone: 'UTC' },
  );
const brewers = ['A', 'B', 'C', 'D', 'E'].map(
  (id) =>
    ({
      id,
      name: id,
      archetype: 'pour_over',
      isDefaultForArchetype: id === 'C',
      archivedAt: id === 'E' ? at : null,
      createdAt: at,
    }) as Brewer,
);
const brew = (id: number, bagId: string, brewerId: string, values: Partial<BrewLog> = {}) =>
  ({
    id: String(id),
    bagId,
    brewerId,
    coffeeId: 'kenya',
    archetype: 'pour_over',
    grinderId: null,
    grindSetting: null,
    brewedAt: `2026-12-${10 + id}T08:00:00.000Z`,
    doseGrams: 15,
    deletedAt: null,
    ...values,
  }) as BrewLog;

function view(bags: ReturnType<typeof bag>[], brews: BrewLog[] = []) {
  const history = brewHistory({
    brews,
    bags: bags.map(historyBag),
    grinders: [],
    events: [],
    zone: 'UTC',
  });
  return barView({ bags, brewers, history, at });
}
const names = (list: readonly { brewer: Brewer }[] | undefined) =>
  list?.map(({ brewer }) => brewer.name);

it('has a row for each of the three brewers used last, and the rest to pick from', () => {
  const brews = [
    brew(1, 'a', 'D'),
    brew(2, 'a', 'C'),
    brew(3, 'a', 'B'),
    brew(4, 'a', 'A'),
    brew(5, 'a', 'B', { doseGrams: 16 }),
    brew(6, 'a', 'E'),
  ];
  const [card] = view([bag('a')], brews).open;
  expect(names(card?.rows)).toEqual(['B', 'A', 'C']);
  expect(card?.rows[0]).toMatchObject({ last: { id: '5' }, next: { source: 1 } });
  // The one that has no row, and never one that is archived.
  expect(card?.others.map(({ name }) => name)).toEqual(['D']);
});

it('starts a new bag with the default brewer', () => {
  const [card] = view([bag('a')]).open;
  expect(names(card?.rows)).toEqual(['C']);
  expect(card?.rows[0]).toMatchObject({ last: null, next: { source: 4 } });
  expect(card?.others.map(({ name }) => name)).toEqual(['A', 'B', 'D']);
});

it('puts each bag where it belongs, and leaves out finished ones', () => {
  const made = view(
    [
      bag('undated', { status: 'resting', roastDate: null }),
      bag('young', { status: 'resting', roastDate: '2026-12-20' }),
      bag('old', { status: 'resting', roastDate: '2026-12-01' }),
      bag('jar', { status: 'frozen' }),
      bag('done', { status: 'finished' }),
      bag('open'),
      bag('used'),
    ],
    [brew(1, 'used', 'A')],
  );
  expect(made.open.map(({ facts }) => facts.bag.id)).toEqual(['used', 'open']);
  expect(made.frozen.map(({ facts }) => facts.bag.id)).toEqual(['jar']);
  expect(made.resting.map((facts) => facts.bag.id)).toEqual(['old', 'young', 'undated']);
});
