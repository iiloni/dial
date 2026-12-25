import { act, fireEvent, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cellarSheet } from '@/lib/cellarSheets';
import { openedDetail } from '@/lib/detailView';
import BarPage from '@/routes/_app/-pages/BarPage';
import { bagOf, emptyBar, frozenBagOf, gear, showAtBar } from '@/test/barRows';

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

describe('the freezer', () => {
  it('is folded beside open bags, and thaws or brews from frozen', async () => {
    const { machine } = gear();
    bagOf('Kenya');
    const id = frozenBagOf('Brazil');
    const { address } = await show();
    const fold = button(/^In the freezer/);
    expect(fold).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(fold);
    fireEvent.click(button('Thaw Brazil'));
    expect(cellarSheet.get()).toMatchObject({ kind: 'thaw' });
    await click('Brew from frozen: Brazil with Machine');
    expect(address()).toEqual({ path: '/brew', search: { bag: id, brewer: machine } });
  });

  it('is unfolded when there is nothing else to brew', async () => {
    gear();
    frozenBagOf('Brazil');
    await show();
    expect(button(/^In the freezer/)).toHaveAttribute('aria-expanded', 'true');
  });
});
