import { act, fireEvent, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { updateBag } from '@/lib/bags';
import { cellarSheet } from '@/lib/cellarSheets';
import { openedDetail } from '@/lib/detailView';
import { bagOf, emptyBar, frozenBagOf, gear, showAtBar } from '@/test/barRows';
import BarPage from './BarPage';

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

it('asks for a new bag when every one is finished', async () => {
  gear();
  updateBag(bagOf('Kenya'), { finished: true });
  await show();
  await click('Open a new bag');
  expect(cellarSheet.get()).toEqual({ kind: 'newBag' });
  expect(cards()).toEqual([]);
});

it('keeps only what belongs together: open bags, then the freezer, and nothing to open', async () => {
  gear();
  bagOf('Kenya');
  frozenBagOf('Jar');
  bagOf('Unopened', { openedDate: null });
  await show();
  expect(cards()).toEqual(['Kenya']);
  expect(button(/^In the freezer/)).toBeVisible();
  expect(screen.queryByText('Unopened')).toBeNull();
});
