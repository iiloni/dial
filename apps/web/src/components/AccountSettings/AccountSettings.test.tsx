import type { AccountSession } from '@dial/shared';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({
  changeAccountName: vi.fn(),
  changePassword: vi.fn(),
  signOut: vi.fn(),
  unsyncedChanges: vi.fn(),
}));
const api = vi.hoisted(() => ({
  sessions: vi.fn(),
  endSession: vi.fn(),
  endOtherSessions: vi.fn(),
  delete: vi.fn(),
}));
const account = { user: { id: 'user-1', name: 'Old Name', email: 'old@example.com' }, token: 't' };
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock('@/lib/auth', () => ({
  authClient: { changePassword: auth.changePassword },
  changeAccountName: auth.changeAccountName,
  getAccounts: () => [account],
  getSignedInUser: () => account.user,
  getAuthToken: () => account.token,
}));
vi.mock('@/lib/accounts', () => ({
  signOutCurrentAccount: auth.signOut,
  unsyncedChanges: auth.unsyncedChanges,
}));
vi.mock('@/lib/account', async (original) => ({
  ...(await original<typeof import('@/lib/account')>()),
  accountApi: api,
}));
vi.mock('sonner', () => ({ toast }));
vi.mock('@/components/ManagementSurface/ManagementSurface', () => ({
  ManagementSurface: ({
    open,
    title,
    footer,
    children,
  }: {
    open: boolean;
    title: string;
    footer?: ReactNode;
    children: ReactNode;
  }) =>
    open && (
      <section role="dialog" aria-label={title}>
        {children}
        {footer}
      </section>
    ),
}));

import { signOutRequest } from '@/components/AccountSwitcher/deviceAccounts';
import { ServerRequestError } from '@/lib/serverRequest';
import { updateSyncStatus } from '@/lib/syncStatus';
import { isUpdateReloadBlocked } from '@/lib/useUpdateReloadBlocked';
import { AccountSettings, SignOut } from './AccountSettings';
import { ChangeName } from './ChangeName';
import { ChangePassword } from './ChangePassword';

const session = (id: string, system: string, current = false): AccountSession => ({
  id,
  createdAt: '2026-12-01T10:00:00.000Z',
  userAgent: `Mozilla/5.0 (${system}) Chrome/143.0.0.0 Safari/537.36`,
  current,
});
const phone = session('phone', 'Linux; Android 16');
const here = session('here', 'X11; Linux x86_64', true);
const laptop = session('laptop', 'Windows NT 10.0');

beforeEach(() => {
  for (const mock of [...Object.values(auth), ...Object.values(api)]) mock.mockReset();
  api.sessions.mockResolvedValue([here, phone, laptop]);
  updateSyncStatus({ offline: false, signedOut: false });
  auth.unsyncedChanges.mockResolvedValue(0);
  signOutRequest.set(null);
});

it('rejects a blank name, keeps a failed draft and closes once saved', async () => {
  const onChanged = vi.fn();
  render(<ChangeName name="Old Name" onChanged={onChanged} />);
  fireEvent.click(screen.getByRole('button', { name: 'Change name' }));
  const field = screen.getByLabelText('Name');
  fireEvent.change(field, { target: { value: '   ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save name' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Enter a name');
  expect(auth.changeAccountName).not.toHaveBeenCalled();

  auth.changeAccountName.mockResolvedValueOnce({ error: { message: 'Session expired' } });
  fireEvent.change(field, { target: { value: '  New Name ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save name' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Session expired');
  expect(screen.getByLabelText('Name')).toHaveValue('  New Name ');

  auth.changeAccountName.mockResolvedValueOnce({ error: null });
  fireEvent.click(screen.getByRole('button', { name: 'Save name' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(auth.changeAccountName).toHaveBeenLastCalledWith('New Name');
  expect(onChanged).toHaveBeenCalledOnce();
});

it('checks the new password before sending it and signs other devices out', async () => {
  render(<ChangePassword />);
  fireEvent.click(screen.getByRole('button', { name: 'Change password' }));
  fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'old-pass' } });
  fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'short' } });
  fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: 'short' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save password' }));
  expect(screen.getByRole('alert')).toHaveTextContent('between 8 and 128');

  fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'new-password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save password' }));
  expect(screen.getByRole('alert')).toHaveTextContent('do not match');
  expect(auth.changePassword).not.toHaveBeenCalled();

  auth.changePassword.mockResolvedValueOnce({ error: null });
  fireEvent.change(screen.getByLabelText('Confirm new password'), {
    target: { value: 'new-password' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save password' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(auth.changePassword).toHaveBeenCalledWith({
    currentPassword: 'old-pass',
    newPassword: 'new-password',
    revokeOtherSessions: true,
  });
});

it('signs out once, and says so when it could not', async () => {
  auth.signOut.mockRejectedValueOnce(new Error('Storage unavailable'));
  render(<SignOut />);
  const button = screen.getByRole('button', { name: 'Sign out' });
  fireEvent.click(button);
  expect(button).toBeDisabled();
  await waitFor(() => expect(button).toBeEnabled());
  expect(toast.error).toHaveBeenCalledOnce();
  expect(signOutRequest.get()).toBeNull();

  auth.signOut.mockReturnValueOnce(new Promise(() => {}));
  fireEvent.click(button);
  expect(button).toBeDisabled();
  fireEvent.click(button);
  await waitFor(() => expect(auth.signOut).toHaveBeenCalledTimes(2));
  expect(button).toBeDisabled();
});

it('asks after all when a change was saved as it signed out', async () => {
  auth.signOut.mockResolvedValueOnce({ pending: 1 });
  render(<SignOut />);
  const button = screen.getByRole('button', { name: 'Sign out' });
  fireEvent.click(button);
  await waitFor(() => expect(signOutRequest.get()).toEqual({ account, again: true, pending: 1 }));
  expect(auth.signOut).toHaveBeenCalledExactlyOnceWith(0);
  await waitFor(() => expect(button).toBeEnabled());
});

it.each([2, null])(
  'asks first when signing out would delete unsent changes (%s)',
  async (pending) => {
    if (pending === null) auth.unsyncedChanges.mockRejectedValue(new Error('Locked'));
    else auth.unsyncedChanges.mockResolvedValue(pending);
    render(<SignOut />);
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(signOutRequest.get()).toEqual({ account, pending }));
    expect(auth.signOut).not.toHaveBeenCalled();
  },
);

const rows = async () => {
  const list = await screen.findByRole('list', { name: 'Sessions' });
  return within(list)
    .getAllByRole('listitem')
    .map((row) => row.getAttribute('aria-label'));
};

it('lists the sessions, this one first, and signs one of the others out', async () => {
  api.sessions.mockResolvedValue([phone, here, laptop]);
  render(<AccountSettings />);
  expect(await rows()).toEqual(['This device', 'Chrome on Android', 'Chrome on Windows']);
  api.endSession.mockRejectedValueOnce(new Error('offline'));
  const button = screen.getByRole('button', { name: /^Sign out Chrome on Android/ });
  fireEvent.click(button);
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not reach the Dial server.');
  api.endSession.mockRejectedValueOnce(new ServerRequestError(401, 'Unauthorized'));
  fireEvent.click(button);
  await waitFor(() =>
    expect(screen.getByRole('alert')).toHaveTextContent('Your session has ended.'),
  );
  api.endSession.mockResolvedValueOnce({ ok: true });
  fireEvent.click(button);
  await waitFor(() => expect(button).not.toBeInTheDocument());
  expect(api.endSession).toHaveBeenLastCalledWith('phone');
  expect(await rows()).toEqual(['This device', 'Chrome on Windows']);
  expect(screen.queryByRole('alert')).toBeNull();
});

it('signs all the others out at once, and asks again after a failed load', async () => {
  api.sessions.mockRejectedValueOnce(new Error('offline'));
  render(<AccountSettings />);
  fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
  api.endOtherSessions.mockResolvedValueOnce({ ok: true });
  fireEvent.click(await screen.findByRole('button', { name: 'Sign out all other devices' }));
  await waitFor(async () => expect(await rows()).toEqual(['This device']));
  expect(screen.queryByRole('button', { name: 'Sign out all other devices' })).toBeNull();
});

it('says that it needs the server, and leaves only signing out', async () => {
  render(<AccountSettings />);
  await rows();
  act(() => updateSyncStatus({ offline: true }));
  expect(screen.getByRole('status')).toHaveTextContent('You are offline.');
  for (const name of ['Change name', 'Change password', 'Delete account'])
    expect(screen.getByRole('button', { name })).toBeDisabled();
  expect(screen.queryByRole('list', { name: 'Sessions' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Sign out' })).toBeEnabled();
});

describe('deleting the account', () => {
  async function open() {
    render(<AccountSettings />);
    await rows();
    fireEvent.click(screen.getByRole('button', { name: 'Delete account' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Delete your account?' }));
    return {
      dialog,
      send: () => fireEvent.click(dialog.getByRole('button', { name: 'Delete account' })),
    };
  }

  it('asks for the password, and then removes everything here too', async () => {
    const { dialog, send } = await open();
    send();
    expect(dialog.getByRole('alert')).toHaveTextContent('Enter your password.');
    expect(api.delete).not.toHaveBeenCalled();
    api.delete.mockResolvedValueOnce({ ok: true });
    auth.signOut.mockReturnValueOnce(new Promise(() => {}));
    fireEvent.change(dialog.getByLabelText('Your password'), { target: { value: 'secret' } });
    send();
    await waitFor(() => expect(auth.signOut).toHaveBeenCalledOnce());
    expect(api.delete).toHaveBeenCalledExactlyOnceWith('secret');
    // Unsent changes went with the account: nothing is asked about them.
    expect(signOutRequest.get()).toBeNull();
    expect(dialog.getByRole('button', { name: 'Deleting…' })).toBeDisabled();
    expect(isUpdateReloadBlocked()).toBe(true);
  });

  it.each([
    [409, 'You are the only admin.', 'You are the only admin.'],
    [403, 'That is not your password.', 'That is not your password.'],
    [401, 'Unauthorized', 'may be deleted already'],
    [0, 'Could not reach the Dial server.', 'Check your connection'],
  ])('keeps everything when the server answers %s', async (status, message, shown) => {
    const { dialog, send } = await open();
    api.delete.mockRejectedValueOnce(new ServerRequestError(status, message));
    fireEvent.change(dialog.getByLabelText('Your password'), { target: { value: 'secret' } });
    send();
    expect(await dialog.findByRole('alert')).toHaveTextContent(shown);
    expect(auth.signOut).not.toHaveBeenCalled();
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(isUpdateReloadBlocked()).toBe(false);
  });
});
