import {
  DEFAULT_USER_SETTINGS,
  fromCelsius,
  type Mode,
  TEMP_UNIT_LABELS,
  toCelsius,
  type UpdateUserSettings,
  type UserSettings,
  updateUserSettingsSchema,
} from '@dial/shared';
import { useLiveQuery } from '@tanstack/react-db';
import { getSignedInUser } from './auth';
import { write } from './collections';
import { setSoundOn } from './soundSetting';
import { userSettings } from './synced/userSettings';
import { useAwaitingSync } from './syncStatus';

/** The settings a user has until they change one, and what a field of theirs reads as. */
export type UserSettingsValues = Omit<UserSettings, 'userId' | 'createdAt' | 'updatedAt'>;

/**
 * The signed-in user's settings: their row, or the defaults while they have none. A user has
 * none until they first change one, so the defaults are what they have, not a placeholder.
 */
export function useUserSettings(): UserSettingsValues & {
  isLoading: boolean;
  /** Theirs may still be on the way: a control must not offer to change the defaults yet. */
  isAwaited: boolean;
} {
  const { data, isLoading } = useLiveQuery((q) => q.from({ settings: userSettings }));
  const isAwaited = useAwaitingSync(isLoading, data?.length ?? 0);
  return { ...DEFAULT_USER_SETTINGS, ...data?.[0], isLoading, isAwaited };
}

/** The same outside React, as they are now. */
export function getUserSettings(): UserSettingsValues {
  return { ...DEFAULT_USER_SETTINGS, ...[...userSettings.values()][0] };
}

/** How the user wants Dial to work. One who has not chosen yet has all of it. */
export const useMode = (): Mode => useUserSettings().mode ?? 'streamlined';
/**
 * Whether the account is known not to have chosen a mode yet. Only once its settings have synced: a
 * device that was offline when it opened does not know, and behaves as Streamlined.
 */
export function useModeUnchosen() {
  const { mode, isLoading } = useUserSettings();
  return mode === null && !isLoading;
}
export const getMode = (): Mode => getUserSettings().mode ?? 'streamlined';

/**
 * Temperatures in the user's unit. Rows have them in °C: `show` and `format` are for what is read
 * from one, and `store` for what was typed or stepped to.
 */
export function useTemperature() {
  const { tempUnit } = useUserSettings();
  const show = (celsius: number) => fromCelsius(celsius, tempUnit);
  return {
    unit: TEMP_UNIT_LABELS[tempUnit],
    show,
    store: (shown: number) => toCelsius(shown, tempUnit),
    format: (celsius: number) => `${show(celsius).toLocaleString()} ${TEMP_UNIT_LABELS[tempUnit]}`,
  };
}

/** Keeps `soundOn` at what the user's row says. Returns what stops that. */
export function watchSound() {
  const follow = () => setSoundOn(getUserSettings().sound);
  const subscription = userSettings.subscribeChanges(follow);
  follow();
  return () => subscription.unsubscribe();
}

/**
 * Changes some of the user's settings. Only the fields given are sent, so another device's
 * change to the rest stands. Without a row yet, this makes it from the defaults.
 */
export function updateUserSettings(settings: UpdateUserSettings) {
  // The server would refuse a wrong one, long after the control that made it is gone.
  const changes = updateUserSettingsSchema.parse(settings);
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
