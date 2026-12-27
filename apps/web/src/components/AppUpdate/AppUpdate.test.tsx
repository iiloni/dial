import { RELEASES_URL } from '@dial/shared';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { updateSyncStatus } from '@/lib/syncStatus';
import { AppUpdate } from './AppUpdate';

const mocks = vi.hoisted(() => ({
  version: {} as object,
  web: {} as object,
  check: vi.fn(),
  reload: vi.fn(),
  native: false,
  install: vi.fn(),
}));
vi.mock('@capacitor/core', async (original) => {
  const actual = await original<typeof import('@capacitor/core')>();
  return {
    ...actual,
    Capacitor: { ...actual.Capacitor, isNativePlatform: () => mocks.native },
    registerPlugin: () => ({ install: mocks.install }),
  };
});
vi.mock('@/lib/serverVersion', () => ({
  useServerVersion: () => mocks.version,
  fetchServerVersion: async () => ({ version: '1.2.0', channel: 'stable' }),
}));
vi.mock('@/lib/webUpdates', () => ({
  useWebUpdates: () => mocks.web,
  reloadForWebUpdate: mocks.reload,
}));
vi.mock('@/components/BrandLockup/BrandLockup', () => ({ BrandLockup: () => null }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.native = false;
  mocks.version = {
    server: { version: '1.2.0', channel: 'stable' },
    checking: false,
    failed: null,
    check: mocks.check,
  };
  mocks.web = { target: null, reloading: false, error: null };
  updateSyncStatus({ incompatibility: null });
});

it('shows both versions, and looks for a new one', () => {
  render(<AppUpdate />);
  expect(screen.getByText('App version')).toBeVisible();
  expect(screen.getByText('Server version')).toBeVisible();
  expect(screen.getByText('1.2.0')).toBeVisible();
  expect(screen.getByText('Stable channel')).toBeVisible();
  expect(screen.getByText('Development build')).toBeVisible();
  expect(screen.getByRole('status')).toHaveTextContent('You have the newest version');
  expect(screen.queryByRole('button', { name: 'Reload to update' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Check for updates' }));
  expect(mocks.check).toHaveBeenCalledOnce();
});

it('reloads into a new version, and says why it could not', () => {
  mocks.web = { target: 'next', reloading: false, error: 'The app update took too long.' };
  render(<AppUpdate />);
  expect(screen.getByRole('status')).toHaveTextContent('A new version is ready.');
  expect(screen.getByRole('alert')).toHaveTextContent('took too long');
  fireEvent.click(screen.getByRole('button', { name: 'Reload to update' }));
  expect(mocks.reload).toHaveBeenCalledOnce();
});

it('does not claim to be up to date without its server', () => {
  mocks.version = { server: null, checking: false, failed: 'unreachable', check: mocks.check };
  render(<AppUpdate />);
  expect(screen.getByText('Unavailable')).toBeVisible();
  expect(screen.getByRole('status')).toHaveTextContent('could not be reached');
});

it('does not blame the connection when the server did answer', () => {
  mocks.version = { server: null, checking: false, failed: 'signed-out', check: mocks.check };
  render(<AppUpdate />);
  expect(screen.getByText('Unavailable')).toBeVisible();
  expect(screen.getByRole('status')).not.toHaveTextContent('could not be reached');
  expect(screen.getByRole('status')).toHaveTextContent('Sign in again');
});

it('warns which side is too old', () => {
  render(<AppUpdate />);
  act(() => updateSyncStatus({ incompatibility: 'server-too-old' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Your server needs an update');
  expect(screen.queryByRole('status')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Reload to update' })).toBeNull();
  act(() => updateSyncStatus({ incompatibility: 'client-too-old' }));
  expect(screen.getByRole('alert')).toHaveTextContent('This app is too old');
  expect(screen.getByRole('button', { name: 'Reload to update' })).toBeEnabled();
});

describe('in the Android app', () => {
  /** The page of an app built as this release. */
  async function renderBuiltAs(version: string, channel = 'stable') {
    mocks.native = true;
    vi.stubEnv('DIAL_VERSION', version);
    vi.stubEnv('DIAL_CHANNEL', channel);
    vi.resetModules();
    const { updateSyncStatus } = await import('@/lib/syncStatus');
    const { AppUpdate } = await import('./AppUpdate');
    render(<AppUpdate />);
    return { updateSyncStatus };
  }

  it('installs its server’s release when that is newer, and says why it could not', async () => {
    await renderBuiltAs('1.1.0');
    expect(screen.getByRole('status')).toHaveTextContent('A newer version is available.');
    expect(screen.queryByRole('button', { name: 'Reload to update' })).toBeNull();
    let fail = (_: Error) => {};
    mocks.install.mockReturnValue(
      new Promise((_, reject) => {
        fail = reject;
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Update to 1.2.0' }));
    expect(await screen.findByRole('button', { name: 'Preparing update…' })).toBeDisabled();
    await vi.waitFor(() =>
      expect(mocks.install).toHaveBeenCalledWith({ version: '1.2.0', channel: 'stable' }),
    );
    fail(new Error('The update checksum did not match. Try again.'));
    expect(await screen.findByRole('alert')).toHaveTextContent('checksum did not match');
    expect(screen.getByRole('button', { name: 'Update to 1.2.0' })).toBeEnabled();
  });

  it.each([
    ['1.2.0', 'stable'],
    ['1.1.0-preview', 'preview'],
    ['', 'dev'],
  ])('has nothing to install as %s of %s', async (version, channel) => {
    await renderBuiltAs(version, channel);
    expect(screen.getByRole('status')).toHaveTextContent('You have the newest version');
    expect(screen.queryByRole('button', { name: /^Update to/ })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Get the new version' })).toBeNull();
  });

  it('links to the releases when it is too old and its server names none it can install', async () => {
    mocks.version = { ...mocks.version, server: { version: null, channel: 'dev' } };
    const { updateSyncStatus } = await renderBuiltAs('1.1.0');
    act(() => updateSyncStatus({ incompatibility: 'client-too-old' }));
    expect(screen.getByRole('link', { name: 'Get the new version' })).toHaveAttribute(
      'href',
      RELEASES_URL,
    );
    expect(screen.queryByRole('button', { name: /^Update to/ })).toBeNull();
  });
});
