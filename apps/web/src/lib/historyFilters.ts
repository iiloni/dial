import { removePreference } from './storage';

/** Where the device keeps an account's filters of the History tab. They name its coffees and gear. */
export const historyFiltersKey = (userId: string) => `dial-history-filters:${userId}`;

/** Removes them from this device. Signing out calls it, once the session is gone. */
export function clearHistoryFilters(userId: string) {
  removePreference(historyFiltersKey(userId));
}
