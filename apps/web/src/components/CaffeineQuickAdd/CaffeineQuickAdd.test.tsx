import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { write } from '@/lib/collections';
import { caffeineEntries } from '@/lib/synced/caffeineEntries';
import { CaffeineQuickAdd } from './CaffeineQuickAdd';

vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { dismiss: vi.fn() }) }));
vi.mock('motion/react', async () => ({
  ...(await vi.importActual<typeof import('motion/react')>('motion/react')),
  useReducedMotion: () => true,
}));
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
  vi.stubGlobal('matchMedia', (media: string) => ({
    matches: false,
    media,
    addEventListener() {},
    removeEventListener() {},
  }));
  Element.prototype.scrollTo = () => {};
  act(() => {
    write(() => {
      for (const id of [...caffeineEntries.keys()]) caffeineEntries.delete(id);
    });
  });
});

function Opener() {
  const [open, setOpen] = useState(false);
  return (
    <TooltipProvider>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      <CaffeineQuickAdd open={open} onClose={() => setOpen(false)} />
    </TooltipProvider>
  );
}
const open = () => fireEvent.click(screen.getByRole('button', { name: 'Open' }));
const buttons = () => within(screen.getByRole('dialog', { name: 'What did you drink?' }));

it('adds with one tap and closes', async () => {
  render(<Opener />);
  open();
  fireEvent.click(buttons().getByRole('button', { name: /^Add Soda/ }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect([...caffeineEntries.values()]).toMatchObject([{ label: 'Soda' }]);
});

it('turns into the form for Custom, ready to type, and starts anew the next time', async () => {
  render(<Opener />);
  open();
  fireEvent.click(buttons().getByRole('button', { name: 'Custom' }));
  const name = screen.getByLabelText('Name');
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
  expect(name).toHaveFocus();
  fireEvent.change(name, { target: { value: 'Mate' } });
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  open();
  fireEvent.click(buttons().getByRole('button', { name: 'Custom' }));
  expect(screen.getByLabelText('Name')).toHaveValue('');
});
