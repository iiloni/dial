import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { addCaffeineEntry } from '@/lib/caffeine';
import { caffeineEntries } from '@/lib/synced/caffeineEntries';
import { updateUserSettings } from '@/lib/userSettings';
import { emptyBar, showAtBar } from '@/test/barRows';
import { CaffeineChip } from './CaffeineChip';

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

beforeEach(() => {
  act(emptyBar);
  toast.mockClear();
});

const drink = (caffeineMg: number, consumedAt = new Date().toISOString()) =>
  addCaffeineEntry({ source: 'custom', label: 'Tea', caffeineMg, consumedAt });
const chip = () => screen.getByRole('link', { name: /Open caffeine/ });

it("has today's total, says when it is over the limit, and opens Insights", async () => {
  drink(300);
  drink(500, new Date(Date.now() - 30 * 3_600_000).toISOString());
  const { address } = await showAtBar(<CaffeineChip />);
  expect(chip()).toHaveTextContent('300 mg today. Open caffeine');
  act(() => void drink(150));
  expect(chip()).toHaveTextContent('450 mg today · over');
  await act(async () => void fireEvent.click(chip()));
  expect(address().path).toBe('/insights');
});

it('adds a usual drink with one tap, which Undo takes back', async () => {
  await showAtBar(<CaffeineChip />);
  fireEvent.click(screen.getByRole('button', { name: 'Add caffeine' }));
  const sheet = within(screen.getByRole('dialog', { name: 'What did you drink?' }));
  expect(sheet.getAllByRole('listitem')).toHaveLength(7);
  fireEvent.click(sheet.getByRole('button', { name: /Black Tea/ }));
  // The page is hidden until the sheet has slid away.
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(chip()).toHaveTextContent('47 mg today');
  expect([...caffeineEntries.values()]).toMatchObject([{ source: 'preset', label: 'Black Tea' }]);
  const [said, { action }] = toast.mock.lastCall as [string, { action: { onClick(): void } }];
  expect(said).toBe('Added Black Tea, 47 mg');
  act(() => action.onClick());
  expect(chip()).toHaveTextContent('0 mg today');
});

it('adds only what the user has a button for', async () => {
  updateUserSettings({ caffeinePresets: [{ id: 'mate', label: 'Mate', caffeineMg: 60 }] });
  await showAtBar(<CaffeineChip />);
  fireEvent.click(screen.getByRole('button', { name: 'Add caffeine' }));
  expect(screen.getAllByRole('listitem').map(({ textContent }) => textContent)).toEqual([
    'Mate60 mg',
  ]);
  act(() => void updateUserSettings({ caffeinePresets: [] }));
  expect(screen.queryByRole('button', { name: 'Add caffeine' })).toBeNull();
});
