import { removePreference } from './storage';

/** `new` is the brew being made, and `edit` the changes to one that was saved. */
export type DraftKind = 'new' | 'edit';

/** Where the device keeps an account's unsaved brew (`lib/brewDraft.ts`). */
export const brewDraftKey = (kind: DraftKind, userId: string) =>
  kind === 'new' ? `dial-brew-draft:${userId}` : `dial-brew-edit:${userId}`;

/** Removes an account's from this device. Signing out calls it, once its session is gone. */
export function clearBrewDrafts(userId: string) {
  removePreference(brewDraftKey('new', userId));
  removePreference(brewDraftKey('edit', userId));
}
