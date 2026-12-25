import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { BarTimeZone } from './BarTimeZone';

const mocks = vi.hoisted(() => ({
  bar: undefined as { id: string; timeZone: string } | undefined,
  here: 'Europe/Berlin' as string | null,
  setBarTimeZone: vi.fn(),
}));
vi.mock('@/lib/bars', () => ({
  useBar: () => ({ bar: mocks.bar, isLoading: false }),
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
});

it('offers the device’s zone when the bar is in another', () => {
  render(<BarTimeZone />);
  expect(screen.getByText('Time zone: Asia/Tokyo')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Use Europe/Berlin' }));
  expect(mocks.setBarTimeZone).toHaveBeenCalledExactlyOnceWith('bar-1', 'Europe/Berlin');
});

it.each(['Asia/Tokyo', null])('offers nothing where that would change nothing (%s)', (here) => {
  mocks.here = here;
  render(<BarTimeZone />);
  expect(screen.getByText('Time zone: Asia/Tokyo')).toBeVisible();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});

it('shows nothing until the bar is on the device', () => {
  mocks.bar = undefined;
  const { container } = render(<BarTimeZone />);
  expect(container).toBeEmptyDOMElement();
});
