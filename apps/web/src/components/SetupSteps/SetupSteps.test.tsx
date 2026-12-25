import { act, fireEvent, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cellarSheet } from '@/lib/cellarSheets';
import { openedDetail } from '@/lib/detailView';
import { updateGrinder } from '@/lib/grinders';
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
  localStorage.clear();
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

describe('a bar that is not set up', () => {
  const steps = () =>
    ['Add your grinder', 'Add your brewer', 'Add your bag'].filter(
      (name) => screen.queryByRole('button', { name: new RegExp(`^${name}`) }) !== null,
    );

  it('says what is still to do, until there is something to brew', async () => {
    await show();
    expect(screen.getByRole('heading', { name: 'Your bar is empty' })).toBeInTheDocument();
    expect(steps()).toEqual(['Add your grinder', 'Add your brewer', 'Add your bag']);
    fireEvent.click(button(/^Add your bag/));
    expect(cellarSheet.get()).toEqual({ kind: 'newBag' });
    await act(async () => void bagOf('Kenya'));
    expect(screen.queryByRole('heading', { name: 'Your bar is empty' })).toBeNull();
    expect(steps()).toEqual(['Add your grinder', 'Add your brewer']);
    for (const [step, kind] of [
      [/^Add your grinder/, 'newGrinder'],
      [/^Add your brewer/, 'newBrewer'],
    ] as const) {
      await click(step);
      expect(cellarSheet.get()).toEqual({ kind });
    }
  });

  it('lets each be skipped, with Undo, and keeps what one would have opened', async () => {
    await show();
    await click('Skip: Add your bag');
    expect(steps()).toEqual(['Add your grinder', 'Add your brewer']);
    const [said, { action }] = toast.mock.calls[0] ?? [];
    expect(said).toBe('Step skipped');
    act(() => action.onClick());
    expect(steps()).toEqual(['Add your grinder', 'Add your brewer', 'Add your bag']);

    for (const step of ['grinder', 'brewer', 'bag']) await click(`Skip: Add your ${step}`);
    expect(steps()).toEqual([]);
    expect(screen.queryByRole('heading', { name: 'To set up' })).toBeNull();
    await click('Open a new bag');
    expect(cellarSheet.get()).toEqual({ kind: 'newBag' });
  });

  it('does not insist on a grinder', async () => {
    const { grinderId } = gear();
    bagOf('Kenya');
    updateGrinder(grinderId, { archived: true });
    await show();
    expect(steps()).toEqual([]);
  });
});
