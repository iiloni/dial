import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { watchUpdates } from '@/lib/updates';
import { SyncHost } from './SyncHost';

const stop = vi.hoisted(() => vi.fn());
vi.mock('@/lib/collections', () => ({}));
vi.mock('@/lib/updates', () => ({ watchUpdates: vi.fn(() => stop) }));
vi.mock('@/components/WebUpdatePrompt/WebUpdatePrompt', () => ({
  WebUpdatePrompt: () => <p>An update</p>,
}));

it('looks for updates for as long as it is there, and offers them', () => {
  const { rerender, unmount } = render(<SyncHost />);
  expect(screen.getByText('An update')).toBeVisible();
  rerender(<SyncHost />);
  expect(watchUpdates).toHaveBeenCalledOnce();
  expect(stop).not.toHaveBeenCalled();
  unmount();
  expect(stop).toHaveBeenCalledOnce();
});
