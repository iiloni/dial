import { removePreference } from './storage';

/** Where the device keeps an account's timer (`lib/brewTimer.ts`). */
export const brewTimerKey = (userId: string) => `dial-brew-timer:${userId}`;

/** Removes an account's timer from this device. Signing out calls it, once its session is gone. */
export function clearBrewTimer(userId: string) {
  removePreference(brewTimerKey(userId));
}
