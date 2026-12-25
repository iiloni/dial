import { removePreference } from './storage';

/** Where the device keeps an account's filters of the Beans tab. They name its roasters. */
export const cellarFiltersKey = (userId: string) => `dial-cellar-filters:${userId}`;

/** Removes them from this device. Signing out calls it, once the session is gone. */
export function clearCellarFilters(userId: string) {
  removePreference(cellarFiltersKey(userId));
}
