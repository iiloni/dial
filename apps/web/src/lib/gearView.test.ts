import type { Brewer, Grinder } from '@dial/shared';
import { expect, it } from 'vitest';
import { listedBrewers, listedGrinders } from './gearView';

const row = (name: string, day: number, rest: object = {}) => ({
  id: name,
  name,
  archivedAt: null,
  createdAt: `2026-12-0${day}T08:00:00.000Z`,
  ...rest,
});
const grinder = (name: string, day: number, rest: object = {}) =>
  row(name, day, { isDefault: false, ...rest }) as unknown as Grinder;
const brewer = (name: string, day: number, archetype: string, rest: object = {}) =>
  row(name, day, { archetype, isDefaultForArchetype: false, ...rest }) as unknown as Brewer;
const names = (list: { inUse: { row: { name: string }; isDefault: boolean }[] }) =>
  list.inUse.map(({ row: { name }, isDefault }) => (isDefault ? `${name}*` : name));
const archived = { archivedAt: '2026-12-09T08:00:00.000Z' };

it('puts the default grinder first, then the rest by name', () => {
  expect(names(listedGrinders([grinder('b', 2), grinder('a', 3), grinder('c', 1)]))).toEqual([
    'c*',
    'a',
    'b',
  ]);
  expect(names(listedGrinders([grinder('b', 1), grinder('a', 3, { isDefault: true })]))).toEqual([
    'a*',
    'b',
  ]);
});

it('says nothing of a default without another to pick, and keeps the archived ones apart', () => {
  const list = listedGrinders([grinder('b', 1, { ...archived, isDefault: true }), grinder('a', 3)]);
  expect(names(list)).toEqual(['a']);
  expect(list.archived.map(({ name }) => name)).toEqual(['b']);
});

it('has a default brewer for each archetype', () => {
  const list = listedBrewers([
    brewer('V60', 2, 'pour_over'),
    brewer('Chemex', 3, 'pour_over'),
    brewer('Moka pot', 1, 'stovetop'),
  ]);
  expect(names(list)).toEqual(['Moka pot', 'V60*', 'Chemex']);
});
