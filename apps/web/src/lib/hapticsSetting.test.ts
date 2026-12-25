import { afterEach, expect, it, vi } from 'vitest';
import { haptics } from './haptics';
import { canVibrate, hapticsOn } from './hapticsSetting';
import { removePreference, writePreference } from './storage';

afterEach(() => {
  removePreference('dial-haptics');
  vi.unstubAllGlobals();
});

it('is on until this device turns it off, and then nothing vibrates', () => {
  const vibrate = vi.fn();
  vi.stubGlobal('navigator', { ...navigator, vibrate });
  expect(hapticsOn()).toBe(true);
  haptics.toggle();
  expect(vibrate).toHaveBeenCalledOnce();
  writePreference('dial-haptics', false);
  haptics.toggle();
  expect(vibrate).toHaveBeenCalledOnce();
});

it.each([
  [true, true, true],
  [true, false, false],
  [false, true, false],
])('is a setting only on what vibrates (vibrate %s, touch %s)', (vibrate, touch, can) => {
  vi.stubGlobal('navigator', vibrate ? { vibrate: () => true } : {});
  vi.stubGlobal('matchMedia', () => ({ matches: touch }));
  expect(canVibrate()).toBe(can);
});
