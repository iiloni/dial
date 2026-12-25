import { act, fireEvent, screen, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { cellarSheet } from '@/lib/cellarSheets';
import { openedDetail } from '@/lib/detailView';
import BarPage from '@/routes/_app/-pages/BarPage';
import { bagOf, emptyBar, gear, pull, showAtBar } from '@/test/barRows';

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
const card = (name: string) => within(screen.getByRole('article', { name }));

it('has a brewer to start a new bag with, and leads to the others', async () => {
  const { grinderId, v60 } = gear();
  const old = bagOf('Kenya');
  pull(old, v60, { grinderId, grindSetting: 7, drinkStyle: 'filter_black', yieldGrams: null });
  const id = bagOf('Brazil');
  const { address } = await show();
  expect(card('Brazil').getByText('No history yet')).toBeVisible();
  await click('Another brewer for Brazil');
  const picker = within(screen.getByRole('dialog', { name: 'Brew Brazil with' }));
  fireEvent.click(picker.getByRole('button', { name: /V60/ }));
  await vi.waitFor(() =>
    expect(address()).toEqual({ path: '/brew', search: { bag: id, brewer: v60 } }),
  );
});
