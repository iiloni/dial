import { CAFFEINE_PRESETS_MAX, DEFAULT_USER_SETTINGS } from '@dial/shared';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { CaffeineSettings } from './CaffeineSettings';

const mocks = vi.hoisted(() => ({
  settings: {} as Record<string, unknown>,
  updateUserSettings: vi.fn(),
  toast: Object.assign(vi.fn(), { error: vi.fn() }),
  bar: undefined as object | undefined,
}));
vi.mock('@/lib/userSettings', () => ({
  useUserSettings: () => mocks.settings,
  getUserSettings: () => mocks.settings,
  updateUserSettings: mocks.updateUserSettings,
}));
vi.mock('@/lib/bars', () => ({ useBar: () => ({ bar: mocks.bar }) }));
vi.mock('sonner', () => ({ toast: mocks.toast }));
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

const show = () =>
  render(
    <TooltipProvider>
      <CaffeineSettings />
    </TooltipProvider>,
  );
const own = [
  { id: 'a', label: 'Flat White', caffeineMg: 130 },
  { id: 'b', label: 'Cola', caffeineMg: 34 },
];
async function choose(preset: string, item: string) {
  fireEvent.keyDown(screen.getByRole('button', { name: `Change ${preset}` }), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('menuitem', { name: item }));
  // It fades out, and the next one must not be taken for it.
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.settings = { ...DEFAULT_USER_SETTINGS, isAwaited: false, isLoading: false };
});
afterEach(() => vi.useRealTimers());

it('saves a number once it rests, each on its own', () => {
  vi.useFakeTimers();
  show();
  const more = screen.getByRole('button', { name: 'More daily limit' });
  fireEvent.click(more);
  fireEvent.click(more);
  fireEvent.click(screen.getByRole('button', { name: 'Less half-life' }));
  expect(screen.getByRole('spinbutton', { name: 'Daily limit, mg' })).toHaveValue('420');
  expect(mocks.updateUserSettings).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(1000));
  expect(mocks.updateUserSettings.mock.calls).toEqual([
    [{ caffeineDailyLimitMg: 420 }],
    [{ caffeineHalfLifeHours: 4.5 }],
  ]);
});

it('takes a bedtime, and keeps the one there was when it is cleared', () => {
  vi.useFakeTimers();
  show();
  const bedtime = screen.getByLabelText('Bedtime');
  fireEvent.change(bedtime, { target: { value: '' } });
  act(() => vi.advanceTimersByTime(1000));
  expect(mocks.updateUserSettings).not.toHaveBeenCalled();
  expect(bedtime).toHaveValue('22:30');
  fireEvent.change(bedtime, { target: { value: '23:15' } });
  act(() => vi.advanceTimersByTime(1000));
  expect(mocks.updateUserSettings).toHaveBeenCalledExactlyOnceWith({ bedtime: '23:15' });
});

it('adds a preset, once it has a name and an amount', () => {
  mocks.settings.caffeinePresets = own;
  show();
  fireEvent.click(screen.getByRole('button', { name: 'Add preset' }));
  const sheet = within(screen.getByRole('dialog', { name: 'New preset' }));
  fireEvent.click(sheet.getByRole('button', { name: 'Save' }));
  expect(sheet.getByRole('alert')).toHaveTextContent('Give it a name.');
  fireEvent.change(sheet.getByLabelText('Name'), { target: { value: ' Mate ' } });
  fireEvent.click(sheet.getByRole('button', { name: 'Save' }));
  expect(sheet.getByRole('alert')).toHaveTextContent('Say how much caffeine it has.');
  const amount = sheet.getByRole('spinbutton', { name: 'Caffeine, mg' });
  fireEvent.change(amount, { target: { value: '80' } });
  fireEvent.blur(amount);
  fireEvent.click(sheet.getByRole('button', { name: 'Save' }));
  expect(mocks.updateUserSettings).toHaveBeenCalledExactlyOnceWith({
    caffeinePresets: [...own, { id: expect.any(String), label: 'Mate', caffeineMg: 80 }],
  });
  expect(screen.queryByRole('dialog')).toBeNull();
  // The next one starts empty.
  fireEvent.click(screen.getByRole('button', { name: 'Add preset' }));
  expect(screen.getByLabelText('Name')).toHaveValue('');
});

it('edits, moves and removes a preset from its menu, without dragging', async () => {
  mocks.settings.caffeinePresets = own;
  show();
  await choose('Cola', 'Move up');
  expect(mocks.updateUserSettings).toHaveBeenLastCalledWith({ caffeinePresets: [own[1], own[0]] });

  await choose('Flat White', 'Edit');
  const sheet = within(screen.getByRole('dialog', { name: 'Edit preset' }));
  expect(sheet.getByLabelText('Name')).toHaveValue('Flat White');
  fireEvent.click(sheet.getByRole('button', { name: 'More caffeine' }));
  fireEvent.click(sheet.getByRole('button', { name: 'Save' }));
  expect(mocks.updateUserSettings).toHaveBeenLastCalledWith({
    caffeinePresets: [{ ...own[0], caffeineMg: 135 }, own[1]],
  });

  await choose('Flat White', 'Remove');
  expect(mocks.updateUserSettings).toHaveBeenLastCalledWith({ caffeinePresets: [own[1]] });
  expect(mocks.toast).toHaveBeenLastCalledWith(
    'Flat White removed',
    expect.objectContaining({ action: expect.objectContaining({ label: 'Undo' }) }),
  );
});

it('offers the defaults back only to a user with presets of their own', async () => {
  const { unmount } = show();
  expect(screen.getAllByRole('listitem')).toHaveLength(7);
  expect(screen.queryByRole('button', { name: 'Restore defaults' })).toBeNull();
  unmount();

  mocks.settings.caffeinePresets = [];
  show();
  expect(screen.getByText('No presets')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Restore defaults' }));
  expect(mocks.updateUserSettings).toHaveBeenCalledExactlyOnceWith({ caffeinePresets: null });
  await waitFor(() => expect(mocks.toast).toHaveBeenCalledOnce());
});

it('leaves the presets alone until the account’s own can be here', () => {
  mocks.settings.isLoading = true;
  const { unmount } = show();
  expect(screen.getByRole('region', { name: 'Presets' })).toHaveTextContent(
    'Not on this device yet',
  );
  expect(screen.queryByRole('button', { name: 'Add preset' })).toBeNull();
  unmount();
  mocks.bar = {};
  show();
  expect(screen.getByRole('button', { name: 'Add preset' })).toBeVisible();
  mocks.bar = undefined;
});

it('says which preset an Undo has no room for', async () => {
  const full = Array.from({ length: CAFFEINE_PRESETS_MAX }, (_, i) => ({
    id: `${i}`,
    label: `Drink ${i}`,
    caffeineMg: i,
  }));
  mocks.settings.caffeinePresets = full;
  show();
  await choose('Drink 3', 'Remove');
  // Another was added in the meantime.
  mocks.settings.caffeinePresets = full.map((each) =>
    each.id === '3' ? { id: 'new', label: 'Mate', caffeineMg: 80 } : each,
  );
  mocks.toast.mock.lastCall?.[1].action.onClick();
  expect(mocks.toast.error).toHaveBeenCalledExactlyOnceWith('No room for Drink 3: 12 is the most.');
});

it('says that a full list is full instead of offering to add', () => {
  mocks.settings.caffeinePresets = Array.from({ length: CAFFEINE_PRESETS_MAX }, (_, i) => ({
    id: `${i}`,
    label: `Drink ${i}`,
    caffeineMg: i,
  }));
  show();
  expect(screen.queryByRole('button', { name: 'Add preset' })).toBeNull();
  expect(screen.getByRole('region', { name: 'Presets' })).toHaveTextContent('12 is the most.');
});
