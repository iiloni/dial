import { RELEASES_URL } from '@dial/shared';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { updateSyncStatus } from '@/lib/syncStatus';
import { holdUpdateReload } from '@/lib/useUpdateReloadBlocked';
import { AppUpdatePrompt } from './AppUpdatePrompt';

const platform = vi.hoisted(() => ({ native: true }));
vi.mock('@/lib/haptics', () => ({ haptics: { selection: vi.fn() } }));
vi.mock('@capacitor/core', async (original) => {
  const actual = await original<typeof import('@capacitor/core')>();
  return {
    ...actual,
    Capacitor: { ...actual.Capacitor, isNativePlatform: () => platform.native },
  };
});

beforeEach(() => {
  platform.native = true;
  updateSyncStatus({ incompatibility: 'client-too-old' });
});

it('links to the new version once the server needs one, and can be put off', () => {
  render(<AppUpdatePrompt />);
  expect(
    screen.getByRole('dialog', { name: 'A newer version is available' }),
  ).toHaveAccessibleDescription(/Your changes stay on this device/);
  expect(screen.getByRole('link', { name: 'Get the new version' })).toHaveAttribute(
    'href',
    RELEASES_URL,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Keep working offline' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it.each([null, 'server-too-old'] as const)('says nothing when the server says %s', (issue) => {
  updateSyncStatus({ incompatibility: issue });
  render(<AppUpdatePrompt />);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('leaves the browser to the web app’s own prompt', () => {
  platform.native = false;
  render(<AppUpdatePrompt />);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('waits while something is being edited', () => {
  const release = holdUpdateReload();
  render(<AppUpdatePrompt />);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  act(release);
  expect(screen.getByRole('dialog')).toBeInTheDocument();
});
