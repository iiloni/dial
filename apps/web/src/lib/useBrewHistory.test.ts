import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { updateSyncStatus } from './syncStatus';
import { useBrewHistory } from './useBrewHistory';

/** What each kind has so far, and whether the server has yet to say that it is all. */
const kinds = vi.hoisted(() => {
  const kind = () => ({ rows: [] as object[], isLoading: true });
  return { bags: kind(), brewers: kind(), grinders: kind(), events: kind(), brews: kind() };
});
vi.mock('./useCellar', () => ({
  useCellar: () => ({ bags: kinds.bags.rows, isLoading: kinds.bags.isLoading, zone: 'UTC' }),
}));
vi.mock('./brewers', () => ({
  useBrewers: () => ({ brewers: kinds.brewers.rows, isLoading: kinds.brewers.isLoading }),
}));
vi.mock('./brews', () => ({
  useBrews: () => ({ brews: kinds.brews.rows, isLoading: kinds.brews.isLoading }),
}));
vi.mock('./grinders', () => ({
  useGrinders: () => ({ grinders: kinds.grinders.rows, isLoading: kinds.grinders.isLoading }),
  useBurrZeroLog: () => ({ events: kinds.events.rows, isLoading: kinds.events.isLoading }),
}));

const facts = { bag: { id: 'bag' }, coffee: {}, portions: [] };

beforeEach(() => {
  vi.useFakeTimers();
  for (const kind of Object.values(kinds)) Object.assign(kind, { rows: [], isLoading: true });
  updateSyncStatus({ offline: false });
});
afterEach(() => vi.useRealTimers());

function open() {
  const { result, rerender } = renderHook(() => useBrewHistory());
  return { isAwaited: () => result.current.isAwaited, rerender };
}

it('waits for bags and brewers for as long as the server may still have some', () => {
  kinds.brewers.rows = [{ id: 'v60' }];
  const { isAwaited, rerender } = open();
  act(() => vi.advanceTimersByTime(60_000));
  expect(isAwaited()).toBe(true);
  // The server has answered: there is none.
  for (const kind of Object.values(kinds)) kind.isLoading = false;
  rerender();
  expect(isAwaited()).toBe(false);
});

it('waits a moment, and no longer, for what a bar may have none of', () => {
  kinds.bags.rows = [facts];
  kinds.brewers.rows = [{ id: 'v60' }];
  const { isAwaited } = open();
  expect(isAwaited()).toBe(true);
  act(() => vi.advanceTimersByTime(500));
  expect(isAwaited()).toBe(false);
});

it('does not wait for a Burr & Zero Log, which most bars have none of', () => {
  kinds.bags.rows = [facts];
  for (const kind of [kinds.brewers, kinds.grinders]) kind.rows = [{ id: 'gear' }];
  Object.assign(kinds.brews, { isLoading: false });
  expect(open().isAwaited()).toBe(false);
});

it('goes on showing the bags of a device that comes back online', () => {
  kinds.bags.rows = [facts];
  updateSyncStatus({ offline: true });
  const { isAwaited } = open();
  expect(isAwaited()).toBe(false);
  // Nothing says yet whether the server has gear or brews.
  act(() => updateSyncStatus({ offline: false }));
  expect(isAwaited()).toBe(false);
});

it('waits for nothing without a connection', () => {
  updateSyncStatus({ offline: true });
  expect(open().isAwaited()).toBe(false);
});
