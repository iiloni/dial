import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { StayError } from '@/lib/leavePage';
import { updateSyncStatus } from '@/lib/syncStatus';
import { SyncIndicator } from './SyncIndicator';

const mocks = vi.hoisted(() => ({
  prepare: vi.fn<() => Promise<void>>(),
  endExpiredSession: vi.fn(),
}));
vi.mock('@/lib/leavePage', async (original) => ({
  ...(await original<typeof import('@/lib/leavePage')>()),
  prepareToLeavePage: mocks.prepare,
}));
vi.mock('@/lib/auth', () => ({ endExpiredSession: mocks.endExpiredSession }));

const synced = {
  pending: 0,
  offline: false,
  signedOut: false,
  incompatibility: null,
  sharedTab: false,
};
afterEach(() => {
  act(() => updateSyncStatus(synced));
  vi.clearAllMocks();
});

it('says nothing while changes reach the server', () => {
  render(<SyncIndicator />);
  expect(document.querySelector('[data-sync-indicator]')).toBeNull();
  expect(screen.getByRole('status')).toBeEmptyDOMElement();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});

it.each([
  [{ offline: true }, 'Offline', 'Dial syncs again once it reaches your server.'],
  [{ offline: true, pending: 2 }, 'Offline · 2 unsaved', '2 changes are kept on this device'],
  [{ offline: true, sharedTab: true }, 'Offline · use the other tab', 'open in another tab'],
  [{ signedOut: true, offline: true, pending: 1 }, 'Signed out · 1 unsaved', '1 change is kept'],
  [
    { incompatibility: 'client-too-old', pending: 3 },
    'Update the app to sync · 3 unsaved',
    'a newer version of Dial',
  ],
  [{ incompatibility: 'server-too-old' }, 'Update the server to sync', 'needs a newer server'],
] as const)('says %j, and more when pressed', (changes, words, more) => {
  updateSyncStatus(changes);
  render(<SyncIndicator />);
  expect(screen.getByRole('status').textContent).toBe(words);
  fireEvent.click(screen.getByRole('button', { name: words }));
  expect(screen.getByRole('dialog')).toHaveTextContent(more);
});

it('has a count beside the icon where the header has no room for words', () => {
  updateSyncStatus({ offline: true, pending: 120 });
  render(<SyncIndicator />);
  expect(screen.getByText('99+')).toBeInTheDocument();
});

it('mentions saving only once it takes long, and never aloud', () => {
  vi.useFakeTimers();
  try {
    updateSyncStatus({ pending: 1 });
    render(<SyncIndicator />);
    act(() => vi.advanceTimersByTime(900));
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    // Another write in between does not start the wait again.
    act(() => updateSyncStatus({ pending: 2 }));
    act(() => vi.advanceTimersByTime(200));
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    act(() => updateSyncStatus({ pending: 0 }));
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    act(() => updateSyncStatus({ pending: 1 }));
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  } finally {
    vi.useRealTimers();
  }
});

/** Opens what the indicator says of an ended session, and returns its button. */
function openSignIn() {
  fireEvent.click(screen.getByRole('button', { name: /^Signed out/ }));
  return screen.getByRole('button', { name: 'Sign in again' });
}

it('signs in again once writes are stored, keeping the unsaved count readable', async () => {
  mocks.prepare.mockResolvedValue();
  act(() => updateSyncStatus({ signedOut: true, pending: 1 }));
  render(<SyncIndicator />);
  fireEvent.click(openSignIn());
  await waitFor(() => expect(mocks.endExpiredSession).toHaveBeenCalledOnce());
  expect(mocks.prepare).toHaveBeenCalledOnce();
  expect(screen.getByRole('status', { hidden: true })).toHaveTextContent('Signed out · 1 unsaved');
});

it.each([
  [new StayError('Finish what you are editing first.'), 'Finish what you are editing first.'],
  [new Error('peekOutbox failed'), 'Changes are still being saved on this device.'],
])('stays while leaving would lose something, and says why', async (reason, text) => {
  mocks.prepare.mockRejectedValueOnce(reason);
  act(() => updateSyncStatus({ signedOut: true }));
  render(<SyncIndicator />);
  const button = openSignIn();
  fireEvent.click(button);
  expect(await screen.findByRole('alert')).toHaveTextContent(text);
  expect(mocks.endExpiredSession).not.toHaveBeenCalled();
  expect(button).toBeEnabled();
});

it('has no way to sign in while the session stands', () => {
  act(() => updateSyncStatus({ incompatibility: 'client-too-old' }));
  render(<SyncIndicator />);
  fireEvent.click(screen.getByRole('button', { name: 'Update the app to sync' }));
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Sign in again' })).not.toBeInTheDocument();
});
