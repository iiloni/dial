import { DEFAULT_USER_SETTINGS } from '@dial/shared';
import { createStore } from './store';

const sound = createStore<boolean>(DEFAULT_USER_SETTINGS.sound);

/**
 * Whether the user wants sounds, for code outside React. It is what they start with until their
 * settings are read on the device, and follows their row from then on (`watchSound` in
 * `lib/userSettings`). It is here so that what plays a sound does not open the account's data.
 */
export const soundOn = sound.get;
export const setSoundOn = sound.set;
