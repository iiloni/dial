import { act, screen, waitFor } from '@testing-library/react';
import { MotionGlobalConfig, motionValue } from 'motion/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { historyFiltersKey } from '@/lib/historyFilters';
import { NO_HISTORY_FILTERS } from '@/lib/historyView';
import { PageSurface } from '@/lib/pageSurface';
import { bagOf, emptyBar, gear, pull, showAtBar } from '@/test/barRows';
import { History } from './History';

vi.mock('@/lib/syncedCollection', async () =>
  (await import('@/test/memoryCollections')).syncedCollectionMock(),
);
vi.mock('@/lib/collections', async () =>
  (await import('@/test/memoryCollections')).collectionsMock(),
);
vi.mock('@/lib/auth', async (original) => ({
  ...(await original<typeof import('@/lib/auth')>()),
  getSignedInUser: () => ({ id: 'ada' }),
}));
MotionGlobalConfig.skipAnimations = true;

beforeEach(emptyBar);

const rows = () => screen.queryAllByRole('listitem');

it('has nothing to show yet, and offers Brew once there is a bag', async () => {
  await showAtBar(<History />);
  await waitFor(() => expect(screen.getByRole('heading', { name: 'No brews yet' })).toBeVisible());
  expect(screen.queryByRole('button', { name: 'Brew' })).toBeNull();
  await act(async () => void bagOf('Kenya'));
  expect(screen.getByRole('button', { name: 'Brew' })).toBeVisible();
});

it('lists brews by day', async () => {
  const { machine } = gear();
  const bagId = bagOf('Kenya');
  pull(bagId, machine);
  pull(bagId, machine, { brewedAt: '2026-01-21T08:00:00.000Z' });
  await showAtBar(<History />);
  expect(screen.getByText('2 brews')).toBeVisible();
  expect(rows()).toHaveLength(2);
});

it('says when the filters match none, and clears them', async () => {
  const { machine } = gear();
  pull(bagOf('Kenya'), machine);
  localStorage.setItem(
    historyFiltersKey('ada'),
    JSON.stringify({ ...NO_HISTORY_FILTERS, tastes: ['watery'] }),
  );
  await showAtBar(<History />);
  await waitFor(() =>
    expect(screen.getByRole('heading', { name: 'No brews match' })).toBeVisible(),
  );
  await act(async () => screen.getByRole('button', { name: 'Clear filters' }).click());
  expect(rows()).toHaveLength(1);
});

it.each([true, false])('scrolls the window only as the page shown: %s', async (active) => {
  const { machine } = gear();
  pull(bagOf('Kenya'), machine);
  const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  const surface = { active, headerHost: null, x: motionValue(0), scrollY: motionValue(500) };
  await showAtBar(
    <PageSurface value={surface}>
      <History />
    </PageSurface>,
  );
  // The router resets the window's scroll as well, to the top.
  const tops = scrollTo.mock.calls.map(([to]) => (to as ScrollToOptions | undefined)?.top);
  expect(tops.includes(500)).toBe(active);
  scrollTo.mockRestore();
});
