import type { PendingMutation } from '@tanstack/react-db';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Forgotten, IsGone } from './blockedWrites';
import { describeChange, forgetGone, isLostWithout, rowsThatStay } from './blockedWrites';

vi.mock('./auth', () => ({
  getAuthToken: () => 'token',
  isSigningOut: () => false,
  resolveSignedInUser: async () => null,
}));
vi.mock('./shapeFetch', () => ({ shapeFetch: () => new Promise(() => {}) }));

// With the real collections, so that what each says of itself is tried.
let synced: typeof import('./syncedCollection').syncedCollections;
beforeAll(async () => {
  ({ syncedCollections: synced } = await import('./syncedCollection'));
  const files = import.meta.glob(['./synced/*.ts', '!./synced/*.test.ts']);
  await Promise.all(Object.values(files).map((load) => load()));
  const { coffees } = await import('./synced/coffees');
  const { bags } = await import('./synced/bags');
  const { grinders } = await import('./synced/grinders');
  for (const [collection, row] of [
    [coffees, { id: 'coffee', name: 'House Espresso' }],
    [bags, { id: 'bag', coffeeId: 'coffee' }],
    [grinders, { id: 'grinder', name: 'Niche' }],
  ] as const)
    (collection._state.syncedData as unknown as Map<string, object>).set(row.id, row);
});

const rules = (id: string) => {
  const found = synced.get(id);
  if (!found) throw new Error(`No collection ${id}`);
  return found;
};
const change = (id: string, type: 'insert' | 'update' | 'delete', row: object, changes = row) =>
  ({
    type,
    key: 'key',
    globalKey: `${id} key`,
    collection: { id },
    original: type === 'insert' ? {} : row,
    modified: { ...row, ...changes },
    changes,
  }) as unknown as PendingMutation;
const gone =
  (...names: string[]): IsGone =>
  (id, key) =>
    names.includes(`${id} ${key}`);

it.each([
  ['bars', { timeZone: 'UTC' }, 'your bar’s time zone'],
  ['userSettings', { sound: true }, 'your settings'],
  ['coffees', { name: 'House Espresso' }, 'the coffee House Espresso'],
  ['bags', { coffeeId: 'coffee' }, 'the bag of House Espresso'],
  ['bags', { coffeeId: 'elsewhere' }, 'the bag of a coffee'],
  ['freezeIntervals', { bagId: 'bag' }, 'the frozen portion of House Espresso'],
  ['brewLogs', { snapshotCoffeeName: 'House Espresso' }, 'the brew of House Espresso'],
  ['caffeineEntries', { source: 'custom', label: 'Matcha' }, 'the drink Matcha'],
  ['caffeineEntries', { source: 'brew', label: 'Kenya' }, 'the caffeine of Kenya'],
  ['grinders', { name: 'Niche' }, 'the grinder Niche'],
  ['burrZeroEvents', { grinderId: 'grinder' }, 'the Burr & Zero Log of Niche'],
  ['brewers', { name: 'V60' }, 'the brewer V60'],
])('names a change to %s %j', (id, row, title) => {
  expect(describeChange(change(id, 'update', row), rules(id)).title).toBe(title);
});

it('has a name for every collection', () => {
  expect([...synced.keys()]).toHaveLength(10);
  for (const { title } of synced.values()) expect(title).toBeTypeOf('function');
});

it.each([
  ['brewLogs', 'insert', {}, 'made'],
  ['brewLogs', 'update', { rating: 3 }, 'changed'],
  ['brewLogs', 'update', { deletedAt: '2026-12-01T00:00:00.000Z' }, 'deleted'],
  ['brewLogs', 'update', { deletedAt: null }, 'changed'],
  ['coffees', 'delete', {}, 'deleted'],
  // Another device may have made that row.
  ['userSettings', 'insert', {}, 'changed'],
] as const)('says what was done: %s %s %j is %s', (id, type, changes, kind) => {
  expect(describeChange(change(id, type, {}, changes), rules(id)).kind).toBe(kind);
});

it.each([
  ['a bag of a coffee that is gone', 'bags', { coffeeId: 'x' }, 'coffees x'],
  ['a brew from a bag that is gone', 'brewLogs', { bagId: 'x' }, 'bags x'],
  ['a brew with a brewer that is gone', 'brewLogs', { brewerId: 'x' }, 'brewers x'],
  ['a portion of a bag that is gone', 'freezeIntervals', { bagId: 'x' }, 'bags x'],
  [
    'part of a portion that is gone',
    'freezeIntervals',
    { bagId: 'bag', asked: { splitFrom: 'x' } },
    'freezeIntervals x',
  ],
  ['new burrs in a grinder that is gone', 'burrZeroEvents', { grinderId: 'x' }, 'grinders x'],
])('loses %s', (_, id, row, name) => {
  expect(isLostWithout(change(id, 'insert', row), rules(id), gone(name))).toBe(true);
  expect(isLostWithout(change(id, 'insert', row), rules(id), gone())).toBe(false);
});

it('loses what is done to a row that is gone, but for one that any change makes', () => {
  for (const type of ['update', 'delete'] as const)
    expect(isLostWithout(change('bags', type, {}), rules('bags'), gone('bags key'))).toBe(true);
  const settings = change('userSettings', 'update', { sound: false });
  expect(isLostWithout(settings, rules('userSettings'), gone('userSettings key'))).toBe(false);
});

it('loses an edit that moves a brew to a bag that is gone, and no other of a brew', () => {
  const lost = gone('bags x');
  const brew = { bagId: 'x', rating: 3 };
  const edit = (changes: object) => change('brewLogs', 'update', brew, changes);
  expect(isLostWithout(edit({ bagId: 'x' }), rules('brewLogs'), lost)).toBe(true);
  expect(isLostWithout(edit({ rating: 4 }), rules('brewLogs'), lost)).toBe(false);
});

it('keeps a brew without the grinder, portion and brew that it names', () => {
  const row = {
    grinderId: 'x',
    snapshotGrinderName: 'DF64',
    freezeIntervalId: 'y',
    previousBrewId: 'z',
    bagId: 'bag',
  };
  const brew = change('brewLogs', 'insert', row);
  const lost = gone('grinders x', 'freezeIntervals y', 'brewLogs z');
  expect(isLostWithout(brew, rules('brewLogs'), lost)).toBe(false);
  const forgotten: Forgotten = new Map();
  expect(forgetGone(brew, rules('brewLogs'), lost, forgotten)).toBe(true);
  const left = {
    grinderId: null,
    snapshotGrinderName: null,
    freezeIntervalId: null,
    previousBrewId: null,
    bagId: 'bag',
  };
  expect(brew).toMatchObject({ modified: left, changes: left });
  expect(forgetGone(brew, rules('brewLogs'), lost, forgotten)).toBe(false);
  // An edit made on top of that has them in its row.
  const edit = change('brewLogs', 'update', row, { rating: 3 });
  expect(forgetGone(edit, rules('brewLogs'), lost, forgotten)).toBe(true);
  expect(edit).toMatchObject({ original: left, modified: left });
  expect(edit.changes).toEqual({ rating: 3 });
});

it('leaves a brew the grinder it had where an edit gave it one that is gone', () => {
  const lost = gone('grinders new', 'freezeIntervals new');
  const forgotten: Forgotten = new Map();
  const old = { grinderId: 'old', snapshotGrinderName: 'Niche', freezeIntervalId: 'old' };
  const news = { grinderId: 'new', snapshotGrinderName: 'DF64' };
  const edit = change('brewLogs', 'update', old, { ...news, freezeIntervalId: 'new', rating: 3 });
  expect(forgetGone(edit, rules('brewLogs'), lost, forgotten)).toBe(true);
  // Its coffee went back into the old portion.
  expect(edit.changes).toEqual({ freezeIntervalId: null, rating: 3 });
  expect(edit.modified).toEqual({ ...old, freezeIntervalId: null, rating: 3 });
  const next = change('brewLogs', 'update', { ...old, ...news }, { rating: 4 });
  expect(forgetGone(next, rules('brewLogs'), lost, forgotten)).toBe(true);
  expect(next.modified).toEqual({ ...old, rating: 4 });
});

describe('what stays since a change is discarded', () => {
  const at = { bagId: 'bag', brewerId: 'brewer', grinderId: 'grinder', deletedAt: null };
  const deleted = { deletedAt: '2026-12-01T00:00:00.000Z' };
  const remove = (id: string, key: string) =>
    ({ ...change(id, 'delete', {}), key }) as unknown as PendingMutation;

  it.each([
    ['a brew that comes back', deleted],
    ['a brew that was moved', { bagId: 'other', brewerId: 'other', grinderId: 'other' }],
  ])('holds what it needs: %s', (_, changes) => {
    const staying = rowsThatStay();
    staying.undone(change('brewLogs', 'update', at, changes), rules('brewLogs'));
    for (const [id, key] of [
      ['bags', 'bag'],
      ['brewers', 'brewer'],
      ['grinders', 'grinder'],
    ] as const)
      expect(staying.refuse(remove(id, key))).toBe(true);
    expect(staying.refuse(remove('bags', 'elsewhere'))).toBe(false);
    expect(staying.refuse(change('bags', 'update', {}))).toBe(false);
    // Deleted again by a change that is still made, or moved.
    staying.made(change('brewLogs', 'update', at, { brewerId: 'other' }));
    expect(staying.refuse(remove('brewers', 'brewer'))).toBe(false);
    expect(staying.refuse(remove('bags', 'bag'))).toBe(true);
    staying.made(change('brewLogs', 'update', at, deleted));
    expect(staying.refuse(remove('bags', 'bag'))).toBe(false);
  });

  it('holds nothing for another change, or for a row that was deleted before it', () => {
    const staying = rowsThatStay();
    staying.undone(change('brewLogs', 'update', at, { rating: 3 }), rules('brewLogs'));
    staying.undone(change('brewLogs', 'insert', at), rules('brewLogs'));
    staying.undone(change('brewLogs', 'delete', { ...at, ...deleted }), rules('brewLogs'));
    expect(staying.refuse(remove('bags', 'bag'))).toBe(false);
  });
});
