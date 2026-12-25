import { DEFAULT_USER_SETTINGS, type UpdateUserSettings, type UserSettings } from '@dial/shared';
import { useLiveQuery } from '@tanstack/react-db';
import { getSignedInUser } from './auth';
import { write } from './collections';
import { userSettings } from './synced/userSettings';

/** The settings a user has until they change one, and what a field of theirs reads as. */
export type UserSettingsValues = Omit<UserSettings, 'userId' | 'createdAt' | 'updatedAt'>;

/**
 * The signed-in user's settings: their row, or the defaults while they have none. A user has
 * none until they first change one, so the defaults are what they have, not a placeholder.
 */
export function useUserSettings(): UserSettingsValues & { isLoading: boolean } {
  const { data, isLoading } = useLiveQuery((q) => q.from({ settings: userSettings }));
  return { ...DEFAULT_USER_SETTINGS, ...data?.[0], isLoading };
}

/**
 * Changes some of the user's settings. Only the fields given are sent, so another device's
 * change to the rest stands. Without a row yet, this makes it from the defaults.
 */
export function updateUserSettings(changes: UpdateUserSettings) {
  const userId = getSignedInUser()?.id;
  if (!userId) throw new Error('Nobody is signed in.');
  return write(() => {
    if (userSettings.has(userId)) {
      userSettings.update(userId, (draft) => {
        Object.assign(draft, changes);
      });
      return;
    }
    // The server's times arrive with the row; these are the device's for the time being.
    const now = new Date().toISOString();
    userSettings.insert({
      userId,
      ...DEFAULT_USER_SETTINGS,
      ...changes,
      createdAt: now,
      updatedAt: now,
    });
  });
}
