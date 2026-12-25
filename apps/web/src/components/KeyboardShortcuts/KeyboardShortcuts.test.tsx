import { act, fireEvent, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { SHORTCUTS, shortcutsHelp } from '@/lib/shortcuts';
import { emptyBar, showAtBar } from '@/test/barRows';
import { KeyboardShortcuts } from './KeyboardShortcuts';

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

beforeEach(() =>
  act(() => {
    emptyBar();
    shortcutsHelp.set(false);
  }),
);

const press = (key: string) => act(async () => void fireEvent.keyDown(document.body, { key }));

it('lists every shortcut behind ?, and leaves the keys to the list while it is open', async () => {
  const { address } = await showAtBar(<KeyboardShortcuts />);
  await press('?');
  const list = screen.getByRole('dialog', { name: 'Keyboard shortcuts' });
  for (const { label } of SHORTCUTS) expect(list).toHaveTextContent(label);
  await press('2');
  expect(address().path).toBe('/');
});

it('adds caffeine with c', async () => {
  await showAtBar(<KeyboardShortcuts />);
  await press('c');
  expect(screen.getByRole('dialog', { name: 'What did you drink?' })).toBeInTheDocument();
});

it.each([
  ['2', '/cellar'],
  ['3', '/insights'],
  ['/', '/cellar'],
  ['b', '/brew'],
])('goes on %s to %s', async (key, path) => {
  const { address } = await showAtBar(<KeyboardShortcuts />);
  await press(key);
  expect(address().path).toBe(path);
});
