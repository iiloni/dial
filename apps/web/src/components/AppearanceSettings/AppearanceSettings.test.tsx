import { DEFAULT_USER_SETTINGS } from '@dial/shared';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { shortcutsHelp } from '@/lib/shortcuts';
import { removePreference } from '@/lib/storage';
import { AppearanceSettings } from './AppearanceSettings';

const mocks = vi.hoisted(() => ({
  canVibrate: true,
  hasMouse: false,
  playSound: vi.fn(),
  updateUserSettings: vi.fn(),
}));
vi.mock('@/lib/sound', () => ({ playSound: mocks.playSound }));
vi.mock('@/lib/userSettings', () => ({
  useUserSettings: () => ({ ...DEFAULT_USER_SETTINGS, sound: false, isAwaited: false }),
  updateUserSettings: mocks.updateUserSettings,
}));
vi.mock('@/lib/hapticsSetting', async (original) => ({
  ...(await original<typeof import('@/lib/hapticsSetting')>()),
  canVibrate: () => mocks.canVibrate,
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.canVibrate = true;
  mocks.hasMouse = false;
  vi.stubGlobal('matchMedia', (media: string) => ({
    matches: mocks.hasMouse,
    media,
    addEventListener() {},
    removeEventListener() {},
  }));
  removePreference('dial-haptics');
});

it('turns sound on for the user, and lets them hear it', () => {
  render(<AppearanceSettings />);
  const sound = screen.getByRole('switch', { name: 'Sound' });
  expect(sound).not.toBeChecked();
  fireEvent.click(sound);
  expect(mocks.updateUserSettings).toHaveBeenCalledExactlyOnceWith({ sound: true });
  expect(mocks.playSound).toHaveBeenCalledExactlyOnceWith('start', true);
});

it('turns haptics off on this device alone', () => {
  render(<AppearanceSettings />);
  const switched = screen.getByRole('switch', { name: 'Haptics' });
  expect(switched).toBeChecked();
  fireEvent.click(switched);
  expect(switched).not.toBeChecked();
  expect(localStorage.getItem('dial-haptics')).toBe('false');
  expect(mocks.updateUserSettings).not.toHaveBeenCalled();
});

it('has no haptics to turn off where nothing vibrates', () => {
  mocks.canVibrate = false;
  render(<AppearanceSettings />);
  expect(screen.queryByRole('switch', { name: 'Haptics' })).toBeNull();
});

it('shows the shortcuts where there is a mouse, and only there', () => {
  const { unmount } = render(<AppearanceSettings />);
  expect(screen.queryByRole('button', { name: 'Show keyboard shortcuts' })).toBeNull();
  unmount();
  mocks.hasMouse = true;
  render(<AppearanceSettings />);
  fireEvent.click(screen.getByRole('button', { name: 'Show keyboard shortcuts' }));
  expect(shortcutsHelp.get()).toBe(true);
});
