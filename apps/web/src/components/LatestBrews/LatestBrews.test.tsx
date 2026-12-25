import { act, fireEvent, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import BrewerView from '@/components/BrewerView/BrewerView';
import GrinderView from '@/components/GrinderView/GrinderView';
import { deleteBrew } from '@/lib/brews';
import { type DetailKind, openedDetail } from '@/lib/detailView';
import { addGrinder } from '@/lib/grinders';
import { bagOf, emptyBar, gear, pull, showAtBar } from '@/test/barRows';

vi.mock('@/lib/syncedCollection', async () =>
  (await import('@/test/memoryCollections')).syncedCollectionMock(),
);
vi.mock('@/lib/collections', async () =>
  (await import('@/test/memoryCollections')).collectionsMock(),
);
vi.mock('@/lib/auth', async () => ({
  ...(await vi.importActual<typeof import('@/lib/auth')>('@/lib/auth')),
  getSignedInUser: () => ({ id: 'ada' }),
}));

beforeEach(emptyBar);

function show(View: typeof GrinderView, kind: DetailKind, id: string) {
  openedDetail.set({ kind, id });
  return showAtBar(<View id={id} />);
}

it.each([
  { kind: 'grinder', View: GrinderView, key: 'grinders' },
  { kind: 'brewer', View: BrewerView, key: 'brewers' },
] as const)(
  'shows the last brews with a $kind, and the way to all of them',
  async ({ kind, View, key }) => {
    const { machine, v60 } = gear();
    const niche = addGrinder({ name: 'Niche', scaleMin: 0, scaleMax: 10, scaleStep: 0.1 });
    const id = kind === 'grinder' ? niche : machine;
    const kenya = bagOf('Kenya');
    const brazil = bagOf('Brazil');
    const at = (day: number) => ({ brewedAt: `2026-01-${day}T08:00:00.000Z`, grinderId: niche });
    pull(kenya, machine, at(12));
    pull(brazil, machine, at(14));
    pull(kenya, machine, at(13));
    pull(kenya, machine, at(11));
    deleteBrew(pull(brazil, machine, at(16)));
    pull(brazil, v60, { ...at(15), grinderId: null });

    const { address } = await show(View, kind, id);
    const card = screen.getByRole('region', { name: 'Brews' });
    const rows = [...card.querySelectorAll('button')].map(({ textContent }) => textContent);
    expect(rows).toHaveLength(4);
    expect(rows.map((text) => text?.match(/Kenya|Brazil/)?.[0])).toEqual([
      'Brazil',
      'Kenya',
      'Kenya',
      undefined,
    ]);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'All 4 brews in History' }));
    });
    expect(address()).toEqual({ path: '/insights', search: { view: 'history' } });
    expect(JSON.parse(localStorage.getItem('dial-history-filters:ada') ?? '')).toMatchObject({
      [key]: [id],
      bags: [],
    });
  },
);

it('says nothing about brews where there are none', async () => {
  const { v60 } = gear();
  await show(BrewerView, 'brewer', v60);
  expect(screen.queryByRole('region', { name: 'Brews' })).toBeNull();
});
