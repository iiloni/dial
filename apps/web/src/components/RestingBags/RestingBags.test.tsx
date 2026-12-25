import { act, fireEvent, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { cellarSheet } from '@/lib/cellarSheets';
import { openedDetail } from '@/lib/detailView';
import { bags } from '@/lib/synced/bags';
import BarPage from '@/routes/_app/-pages/BarPage';
import { bagOf, emptyBar, gear, showAtBar } from '@/test/barRows';

const toast = vi.hoisted(() => Object.assign(vi.fn(), { dismiss: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
vi.mock('@/lib/auth', async (original) => ({
  ...(await original<typeof import('@/lib/auth')>()),
  getSignedInUser: () => ({ id: 'ada' }),
}));
vi.mock('@/lib/syncedCollection', async () =>
  (await import('@/test/memoryCollections')).syncedCollectionMock(),
);
vi.mock('@/lib/collections', async () =>
  (await import('@/test/memoryCollections')).collectionsMock(),
);
vi.mock('@/components/PageHeader/PageHeader', () => ({
  PageHeader: ({ title }: { title: string }) => <h1>{title}</h1>,
}));

beforeEach(() => {
  act(() => {
    emptyBar();
    cellarSheet.set(null);
    openedDetail.set(null);
  });
  toast.mockClear();
});

const show = () => showAtBar(<BarPage />);
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const click = (name: string | RegExp) => act(async () => void fireEvent.click(button(name)));
const cards = () =>
  screen.queryAllByRole('article').map((article) => article.getAttribute('aria-label'));

it('offers to open a bag only while none is open', async () => {
  gear();
  bagOf('Kenya', { openedDate: null, roastDate: '2026-01-05' });
  const id = bagOf('Brazil', { openedDate: null, roastDate: '2026-01-01' });
  await show();
  const offers = screen.getAllByRole('button', { name: /^Open (Kenya|Brazil)$/ });
  expect(offers.map((offer) => offer.getAttribute('aria-label'))).toEqual([
    'Open Brazil',
    'Open Kenya',
  ]);
  await click('Open Brazil');
  expect(bags.get(id)?.status).toBe('active');
  expect(cards()).toEqual(['Brazil']);
  expect(screen.queryByRole('button', { name: 'Open Kenya' })).toBeNull();
});
