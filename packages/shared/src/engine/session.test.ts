import { expect, it } from 'vitest';
import { brewSession, type ChainedBrew, earlierBrews } from './session';

const brew = (id: string, previousBrewId: string | null, day: number, deleted = false) =>
  ({
    id,
    previousBrewId,
    brewedAt: Date.UTC(2026, 11, day),
    deletedAt: deleted ? Date.UTC(2026, 11, 31) : null,
  }) satisfies ChainedBrew;

const first = brew('a', null, 1);
const second = brew('b', 'a', 2, true);
const third = brew('c', 'b', 4);
const branch = brew('d', 'a', 3);
const other = brew('e', null, 2);
const all = [third, other, branch, second, first];

it('is every brew that leads back to the same first one, in order, without the deleted', () => {
  for (const from of [first, second, third, branch]) {
    expect(brewSession(from, all).map(({ id }) => id)).toEqual(['a', 'd', 'c']);
  }
  expect(brewSession(other, all)).toEqual([other]);
});

it('orders brews of one moment by id', () => {
  const same = [brew('z', 'a', 1), brew('y', 'a', 1), first];
  expect(brewSession(first, same).map(({ id }) => id)).toEqual(['a', 'y', 'z']);
});

it('takes a brew that is not saved yet, and leaves out a chain that is gone', () => {
  expect(brewSession(brew('new', 'c', 5), all).map(({ id }) => id)).toEqual(['a', 'd', 'c', 'new']);
  expect(brewSession(brew('new', 'gone', 5), all).map(({ id }) => id)).toEqual(['new']);
});

it('leads back through the brews before it, passing over deleted ones', () => {
  expect(earlierBrews(brew('new', 'c', 5), all)).toEqual([third, first]);
  expect(earlierBrews(branch, all)).toEqual([first]);
  expect(earlierBrews(first, all)).toEqual([]);
  expect(earlierBrews(brew('new', 'gone', 5), all)).toEqual([]);
});

it('ends on a loop, which only a broken row could make', () => {
  const loop = [brew('x', 'y', 1), brew('y', 'x', 2)];
  expect(earlierBrews(loop[0]!, loop)).toHaveLength(2);
  expect(brewSession(loop[0]!, loop)).toHaveLength(1);
});
