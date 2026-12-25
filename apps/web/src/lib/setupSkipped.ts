import { z } from 'zod';
import { removePreference } from './storage';

/**
 * Where a device keeps the setup steps that an account skipped. It is not synced: a step matters
 * only until the first bag and brewer, and those are, so doing it anywhere ends it everywhere.
 */
export const setupSkippedKey = (userId: string) => `dial-setup-skipped:${userId}`;
export const setupSkippedSchema = z.array(z.string());
export const NONE_SKIPPED: string[] = [];

/** Removes them from this device. Signing out calls it, once the session is gone. */
export function clearSetupSkipped(userId: string) {
  removePreference(setupSkippedKey(userId));
}
