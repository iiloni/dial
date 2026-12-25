import { expect, it } from 'vitest';
import type { BurrEvent } from './burrs';
import { burrHistory } from './burrs';
import { brewSession, type ChainedBrew, earlierBrews, grindChange } from './session';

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

it('walks a long chain once', () => {
  const chain = Array.from({ length: 5000 }, (_, index) =>
    brew(`b${index}`, index === 0 ? null : `b${index - 1}`, 1 + index / 1000),
  );
  const start = performance.now();
  expect(brewSession(chain.at(-1)!, chain)).toHaveLength(5000);
  // Each brew walking to the first one by itself takes seconds.
  expect(performance.now() - start).toBeLessThan(500);
});

const event = (day: number, zeroOffsetDelta?: number): BurrEvent => ({
  grinderId: 'niche',
  eventType: zeroOffsetDelta === undefined ? 'swap_burrs' : 'adjust_zero',
  occurredAt: Date.UTC(2026, 11, day),
  zeroOffsetDelta: zeroOffsetDelta ?? null,
});

it.each<
  [
    what: string,
    from: [day: number, grind: number],
    to: [day: number, grind: number],
    events: BurrEvent[],
    change: object,
  ]
>([
  ['finer', [1, 4.3], [2, 4.1], [], { by: 0.2, way: 'finer', zeroMoved: false }],
  ['coarser', [1, 4.1], [2, 4.4], [], { by: 0.3, way: 'coarser', zeroMoved: false }],
  ['the same', [1, 4.3], [2, 4.3], [], { by: 0, way: null, zeroMoved: false }],
  [
    'the same on a zero that moved',
    [1, 4.3],
    [3, 4.8],
    [event(2, 0.5)],
    { by: 0, way: null, zeroMoved: true },
  ],
  [
    'finer though the dial reads more',
    [1, 4.3],
    [3, 4.6],
    [event(2, 0.5)],
    { by: 0.2, way: 'finer', zeroMoved: true },
  ],
  [
    'finer, with the zero moved after both',
    [1, 4.3],
    [2, 4.1],
    [event(3, 0.5)],
    { by: 0.2, way: 'finer', zeroMoved: false },
  ],
])('compares grinds on one zero: %s', (_, from, to, events, change) => {
  const { stitch } = burrHistory('niche', events);
  const shot = ([day, grindSetting]: [number, number]) => ({
    grinderId: 'niche',
    grind: stitch({ brewedAt: Date.UTC(2026, 11, day), grindSetting }),
  });
  expect(grindChange(shot(from), shot(to), 'lower_is_finer')).toEqual({ kind: 'moved', ...change });
});

it('compares no grinds across a burr swap, two grinders, or a shot without one', () => {
  const { stitch } = burrHistory('niche', [event(2)]);
  const on = (day: number, grinderId: string | null = 'niche') => ({
    grinderId,
    grind: stitch({ brewedAt: Date.UTC(2026, 11, day), grindSetting: 4 }),
  });
  expect(grindChange(on(1), on(3), 'lower_is_finer')).toEqual({ kind: 'burrs_swapped' });
  expect(grindChange(on(3), on(4, 'other'), 'lower_is_finer')).toEqual({ kind: 'other_grinder' });
  expect(grindChange(on(3), { grinderId: 'niche', grind: null }, 'lower_is_finer')).toBeNull();
  expect(grindChange(on(3, null), on(4, null), null)).toBeNull();
  expect(
    grindChange(
      on(3),
      { ...on(4), grind: { raw: 5, adjusted: 5, baseline: 1 } },
      'higher_is_finer',
    ),
  ).toMatchObject({ by: 1, way: 'finer' });
});
