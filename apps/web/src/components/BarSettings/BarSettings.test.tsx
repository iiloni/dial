import { DEFAULT_USER_SETTINGS } from '@dial/shared';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { toast } from 'sonner';
import { beforeEach, expect, it, vi } from 'vitest';
import { updateSyncStatus } from '@/lib/syncStatus';
import { BarSettings } from './BarSettings';

const mocks = vi.hoisted(() => ({
  bar: undefined as { id: string; timeZone: string } | undefined,
  here: 'Europe/Berlin' as string | null,
  isLoading: false,
  settings: {} as object,
  setBarTimeZone: vi.fn(),
  updateUserSettings: vi.fn(),
}));
vi.mock('@/lib/bars', () => ({
  useBar: () => ({ bar: mocks.bar, isLoading: mocks.isLoading }),
  setBarTimeZone: mocks.setBarTimeZone,
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn() } }));
vi.mock('@/lib/userSettings', () => ({
  useUserSettings: () => mocks.settings,
  useMode: () => 'streamlined',
  updateUserSettings: mocks.updateUserSettings,
}));
vi.mock('@dial/shared', async (original) => ({
  ...(await original<typeof import('@dial/shared')>()),
  deviceTimeZone: () => mocks.here,
}));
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

beforeEach(() => {
  vi.clearAllMocks();
  mocks.bar = { id: 'bar-1', timeZone: 'Asia/Tokyo' };
  mocks.here = 'Europe/Berlin';
  mocks.isLoading = false;
  mocks.settings = { ...DEFAULT_USER_SETTINGS, isAwaited: false };
  updateSyncStatus({ offline: false });
});

it('changes the mode and the unit, each on its own', () => {
  render(<BarSettings />);
  expect(screen.getByRole('button', { name: 'Streamlined' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(screen.getByText(/^Every control and chart, straight away\./)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Guided' }));
  expect(mocks.updateUserSettings).toHaveBeenLastCalledWith({ mode: 'guided' });
  fireEvent.click(screen.getByRole('button', { name: '°F' }));
  expect(mocks.updateUserSettings).toHaveBeenLastCalledWith({ tempUnit: 'f' });
});

it('picks a currency by its name or its code', () => {
  // Firefox's list has them all.
  vi.spyOn(Intl, 'supportedValuesOf').mockReturnValue(['EUR', 'USD', 'XAU', 'XOF']);
  render(<BarSettings />);
  fireEvent.click(screen.getByRole('button', { name: 'Change currency, USD' }));
  const picker = within(screen.getByRole('dialog', { name: 'Currency' }));
  expect(picker.getByRole('button', { name: /^US Dollar/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  // Gold is not money here, and francs of several countries are.
  const offered = picker.getAllByRole('button').map((each) => each.getAttribute('data-value'));
  expect(offered).toContain('XOF');
  expect(offered).not.toContain('XAU');
  fireEvent.change(picker.getByRole('searchbox'), { target: { value: 'eur' } });
  fireEvent.click(picker.getByRole('button', { name: /^Euro ?EUR/ }));
  expect(mocks.updateUserSettings).toHaveBeenCalledExactlyOnceWith({ currency: 'EUR' });
  expect(screen.queryByRole('dialog')).toBeNull();
  vi.mocked(Intl.supportedValuesOf).mockRestore();
});

it('picks a time zone', () => {
  render(<BarSettings />);
  fireEvent.click(screen.getByRole('button', { name: 'Change time zone' }));
  const picker = within(screen.getByRole('dialog', { name: 'Time zone' }));
  expect(picker.getByRole('button', { name: /^Asia\/Tokyo/ })).toHaveTextContent('GMT+9');
  fireEvent.change(picker.getByRole('searchbox'), { target: { value: 'nowhere' } });
  expect(picker.getByText('No time zone matches.')).toBeVisible();
  fireEvent.change(picker.getByRole('searchbox'), { target: { value: 'new york' } });
  fireEvent.click(picker.getByRole('button', { name: /^America\/New York/ }));
  expect(mocks.setBarTimeZone).toHaveBeenCalledExactlyOnceWith('bar-1', 'America/New_York');
  expect(toast.success).toHaveBeenCalledExactlyOnceWith('Time zone set to America/New York');
});

it('says nothing of a zone that was already chosen, or could not be saved', () => {
  render(<BarSettings />);
  const pick = (name: RegExp) => {
    fireEvent.click(screen.getByRole('button', { name: 'Change time zone' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }));
  };
  pick(/^Asia\/Tokyo/);
  expect(mocks.setBarTimeZone).not.toHaveBeenCalled();
  mocks.setBarTimeZone.mockImplementationOnce(() => {
    throw new Error('This account is signing out.');
  });
  pick(/^UTC/);
  expect(mocks.setBarTimeZone).toHaveBeenCalledOnce();
  expect(toast.success).not.toHaveBeenCalled();
});

it('offers the device’s zone when the bar is in another', () => {
  render(<BarSettings />);
  expect(screen.getByText('Asia/Tokyo (GMT+9)')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Use Europe/Berlin' }));
  expect(mocks.setBarTimeZone).toHaveBeenCalledExactlyOnceWith('bar-1', 'Europe/Berlin');
});

it.each(['Asia/Tokyo', null])('offers nothing where that would change nothing (%s)', (here) => {
  mocks.here = here;
  render(<BarSettings />);
  expect(screen.getByText('Asia/Tokyo (GMT+9)')).toBeVisible();
  expect(screen.queryByRole('button', { name: /^Use/ })).not.toBeInTheDocument();
});

it('shows nothing while the bar is on its way, and only its zone is missing when it cannot come', () => {
  mocks.bar = undefined;
  mocks.isLoading = true;
  const { container } = render(<BarSettings />);
  expect(container).toBeEmptyDOMElement();
  act(() => updateSyncStatus({ offline: true }));
  expect(screen.getByRole('region', { name: 'Time zone' })).toHaveTextContent(
    'Not on this device yet',
  );
  expect(screen.getByRole('button', { name: 'Guided' })).toBeEnabled();
});

it('offers no change before the user’s settings have come', () => {
  mocks.settings = { ...DEFAULT_USER_SETTINGS, isAwaited: true };
  const { container } = render(<BarSettings />);
  expect(container).toBeEmptyDOMElement();
});
