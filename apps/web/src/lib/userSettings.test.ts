import { DEFAULT_USER_SETTINGS, type UserSettings } from '@dial/shared';
import { createCollection, localOnlyCollectionOptions } from '@tanstack/react-db';
import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('./auth', () => ({
  getSignedInUser: () => ({ id: 'me', name: '', email: 'me@example.com' }),
}));
vi.mock('./collections', () => ({ write: (change: () => void) => change() }));
vi.mock('./synced/userSettings', () => ({
  userSettings: createCollection(
    localOnlyCollectionOptions<UserSettings, string>({
      id: 'settings',
      getKey: (row) => row.userId,
    }),
  ),
}));

const { userSettings } = await import('./synced/userSettings');
const { soundOn } = await import('./soundSetting');
const { getUserSettings, updateUserSettings, useMode, useTemperature, watchSound } = await import(
  './userSettings'
);

afterEach(() => {
  if (userSettings.has('me')) userSettings.delete('me');
});

it('reads the defaults until something is changed, and then keeps both of two quick changes', () => {
  expect(getUserSettings()).toEqual(DEFAULT_USER_SETTINGS);
  updateUserSettings({ tempUnit: 'f' });
  updateUserSettings({ currency: 'EUR' });
  expect(getUserSettings()).toMatchObject({ tempUnit: 'f', currency: 'EUR', bedtime: '22:30' });
  expect(userSettings.size).toBe(1);
});

it('refuses a value the server would refuse, and rounds as it does', () => {
  expect(() => updateUserSettings({ bedtime: '25:00' })).toThrow();
  expect(() => updateUserSettings({})).toThrow();
  expect(userSettings.size).toBe(0);
  updateUserSettings({ caffeineHalfLifeHours: 5.25 });
  expect(getUserSettings().caffeineHalfLifeHours).toBe(5.3);
});

it('is Streamlined until a mode is chosen', () => {
  const { result } = renderHook(useMode);
  expect(result.current).toBe('streamlined');
  act(() => updateUserSettings({ mode: 'guided' }));
  expect(result.current).toBe('guided');
});

it('shows a temperature in the user’s unit and stores it in °C', () => {
  const { result } = renderHook(useTemperature);
  expect(result.current.format(93.5)).toBe('93.5 °C');
  act(() => updateUserSettings({ tempUnit: 'f' }));
  expect(result.current.format(93.5)).toBe('200 °F');
  expect(result.current.show(93.3)).toBe(200);
  expect(result.current.store(200)).toBe(93.3);
});

it('tells what plays sounds whether it may, for as long as it is watched', () => {
  const stop = watchSound();
  expect(soundOn()).toBe(true);
  updateUserSettings({ sound: false });
  expect(soundOn()).toBe(false);
  updateUserSettings({ sound: true });
  expect(soundOn()).toBe(true);
  stop();
  updateUserSettings({ sound: false });
  expect(soundOn()).toBe(true);
});
