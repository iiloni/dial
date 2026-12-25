import type { VersionInfo } from '@dial/shared';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { removePreference } from '@/lib/storage';
import { updateSyncStatus } from '@/lib/syncStatus';
import { holdUpdateReload } from '@/lib/useUpdateReloadBlocked';
import { AppUpdatePrompt } from './AppUpdatePrompt';

const mocks = vi.hoisted(() => ({
  native: true,
  server: null as VersionInfo | null,
  pathname: '/',
  navigate: vi.fn(),
}));
vi.mock('@/lib/haptics', () => ({ haptics: { selection: vi.fn() } }));
vi.mock('@/lib/serverVersion', () => ({ useKnownServerVersion: () => mocks.server }));
vi.mock('@/lib/androidUpdate', () => ({
  canInstallRelease: (server: VersionInfo | null) => mocks.native && server !== null,
}));
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => mocks.navigate,
  useRouterState: () => mocks.pathname,
}));
vi.mock('@capacitor/core', async (original) => {
  const actual = await original<typeof import('@capacitor/core')>();
  return { ...actual, Capacitor: { ...actual.Capacitor, isNativePlatform: () => mocks.native } };
});

const release = (version: string): VersionInfo => ({ version, channel: 'stable' });
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.native = true;
  mocks.server = null;
  mocks.pathname = '/';
  removePreference('dial-android-update-put-off');
  updateSyncStatus({ incompatibility: null });
});

it('offers each newer release once', () => {
  mocks.server = release('1.2.0');
  const { unmount } = render(<AppUpdatePrompt />);
  expect(screen.getByRole('dialog', { name: 'App update available' })).toHaveAccessibleDescription(
    /runs Dial 1\.2\.0/,
  );
  click('Later');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  unmount();
  const { rerender } = render(<AppUpdatePrompt />);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  mocks.server = release('1.3.0');
  rerender(<AppUpdatePrompt />);
  expect(screen.getByRole('dialog')).toBeInTheDocument();
});

it('leads to the Update page, and says nothing there', () => {
  mocks.server = release('1.2.0');
  const { unmount } = render(<AppUpdatePrompt />);
  click('Go to Update');
  expect(mocks.navigate).toHaveBeenCalledWith({ to: '/settings/update' });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  unmount();
  mocks.server = release('1.3.0');
  mocks.pathname = '/settings/update';
  render(<AppUpdatePrompt />);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('explains a required update even for a release that was put off, until the app starts again', () => {
  mocks.server = release('1.2.0');
  const { unmount } = render(<AppUpdatePrompt />);
  click('Later');
  act(() => updateSyncStatus({ incompatibility: 'client-too-old' }));
  expect(
    screen.getByRole('dialog', { name: 'Update required to sync' }),
  ).toHaveAccessibleDescription(/Your changes stay on this device/);
  click('Keep working offline');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  unmount();
  render(<AppUpdatePrompt />);
  expect(screen.getByRole('dialog', { name: 'Update required to sync' })).toBeInTheDocument();
});

it.each([null, 'server-too-old'] as const)('says nothing when the server says %s', (issue) => {
  updateSyncStatus({ incompatibility: issue });
  render(<AppUpdatePrompt />);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('leaves the browser to the web app’s own prompt', () => {
  mocks.native = false;
  updateSyncStatus({ incompatibility: 'client-too-old' });
  render(<AppUpdatePrompt />);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('waits while something is being edited', () => {
  updateSyncStatus({ incompatibility: 'client-too-old' });
  const done = holdUpdateReload();
  render(<AppUpdatePrompt />);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  act(done);
  expect(screen.getByRole('dialog')).toBeInTheDocument();
});
