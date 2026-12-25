import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { updateSyncStatus } from '@/lib/syncStatus';
import { BarSettings } from './BarSettings';

const mocks = vi.hoisted(() => ({
  bar: undefined as { id: string; timeZone: string } | undefined,
  here: 'Europe/Berlin' as string | null,
  isLoading: false,
  setBarTimeZone: vi.fn(),
}));
vi.mock('@/lib/bars', () => ({
  useBar: () => ({ bar: mocks.bar, isLoading: mocks.isLoading }),
  setBarTimeZone: mocks.setBarTimeZone,
}));
vi.mock('@dial/shared', async (original) => ({
  ...(await original<typeof import('@dial/shared')>()),
  deviceTimeZone: () => mocks.here,
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.bar = { id: 'bar-1', timeZone: 'Asia/Tokyo' };
  mocks.here = 'Europe/Berlin';
  mocks.isLoading = false;
  updateSyncStatus({ offline: false });
});

it('offers the device’s zone when the bar is in another', () => {
  render(<BarSettings />);
  expect(screen.getByText('Asia/Tokyo')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Use Europe/Berlin' }));
  expect(mocks.setBarTimeZone).toHaveBeenCalledExactlyOnceWith('bar-1', 'Europe/Berlin');
});

it.each(['Asia/Tokyo', null])('offers nothing where that would change nothing (%s)', (here) => {
  mocks.here = here;
  render(<BarSettings />);
  expect(screen.getByText('Asia/Tokyo')).toBeVisible();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});

it('shows nothing while the bar is on its way, and says so when it cannot come', () => {
  mocks.bar = undefined;
  mocks.isLoading = true;
  const { container } = render(<BarSettings />);
  expect(container).toBeEmptyDOMElement();
  act(() => updateSyncStatus({ offline: true }));
  expect(screen.getByRole('heading', { name: 'Not on this device yet' })).toBeInTheDocument();
});
