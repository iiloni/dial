import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { watchUpdates } from '@/lib/updates';
import { watchSound } from '@/lib/userSettings';
import { SyncHost } from './SyncHost';

const stop = vi.hoisted(() => vi.fn());
vi.mock('@/lib/collections', () => ({}));
vi.mock('@/lib/updates', () => ({ watchUpdates: vi.fn(() => stop) }));
vi.mock('@/lib/userSettings', () => ({ watchSound: vi.fn(() => stop) }));
// Shown in the Android app alone, and needs a router.
vi.mock('@/components/AppUpdatePrompt/AppUpdatePrompt', () => ({ AppUpdatePrompt: () => null }));
vi.mock('@/components/WebUpdatePrompt/WebUpdatePrompt', () => ({
  WebUpdatePrompt: () => <p>An update</p>,
}));

it('looks for updates and follows the sound setting for as long as it is there', () => {
  const { rerender, unmount } = render(<SyncHost />);
  expect(screen.getByText('An update')).toBeVisible();
  rerender(<SyncHost />);
  expect(watchUpdates).toHaveBeenCalledOnce();
  expect(watchSound).toHaveBeenCalledOnce();
  expect(stop).not.toHaveBeenCalled();
  unmount();
  expect(stop).toHaveBeenCalledTimes(2);
});
