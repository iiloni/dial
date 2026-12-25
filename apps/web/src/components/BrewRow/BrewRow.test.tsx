import { act, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { connectDetailView } from '@/lib/detailView';
import { brewLogs } from '@/lib/synced/brewLogs';
import { bagOf, emptyBar, gear, pull, showAtBar } from '@/test/barRows';
import { BrewRow } from './BrewRow';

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

beforeEach(emptyBar);

function aBrew() {
  const { machine } = gear();
  const bagId = bagOf('Kenya', { priceCents: 2000 });
  const brew = brewLogs.get(pull(bagId, machine, { tasteBucket: 'sour', rating: 4 }));
  if (!brew) throw new Error('No brew');
  return brew;
}

it('shows a brew in full, and opens it', async () => {
  const brew = aBrew();
  await showAtBar(<BrewRow brew={brew} when="8:00 AM" currency="USD" />);
  const row = screen.getByRole('button');
  for (const text of ['Kenya · Harbor', '8:00 AM', '18 g → 36 g · 29 s', 'Machine · ', '$1.44'])
    expect(row).toHaveTextContent(text);
  const show = vi.fn();
  const disconnect = connectDetailView({ show, back() {}, pushed: () => false });
  act(() => row.click());
  expect(show).toHaveBeenCalledWith({ kind: 'brew', id: brew.id }, { push: true });
  disconnect();
});

it('leaves the coffee out in the list of one bag', async () => {
  await showAtBar(<BrewRow brew={aBrew()} when="Today" currency="USD" ofBag />);
  expect(screen.getByRole('button')).toHaveTextContent('Machine');
  expect(screen.getByRole('button')).not.toHaveTextContent('Kenya');
});
