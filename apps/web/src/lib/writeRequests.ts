import {
  DEFAULT_USER_SETTINGS,
  type UpdateUserSettings,
  updateUserSettingsSchema,
  userSettingsSchema,
} from '@dial/shared';
import type { PendingMutation } from '@tanstack/react-db';
import type { z } from 'zod';
import type { WriteRules } from './syncedCollection';

// What each queued change sends. The outbox keeps a change's row before (`original`) and after
// (`modified`) and the fields it changed (`changes`) across reloads and app updates, so
// everything a request needs is worked out from those three, and from rows of an older shape.

/** The changed fields the server takes, or null when there are none. */
export function changedFields<T extends z.ZodObject>(
  schema: T,
  changes: object,
): z.output<T> | null {
  const sent = Object.entries(changes).filter(
    ([field, value]) => field in schema.shape && value !== undefined,
  );
  return sent.length === 0 ? null : schema.parse(Object.fromEntries(sent));
}

type Change = Pick<PendingMutation, 'type' | 'changes' | 'modified'>;

/**
 * The fields a change sets on the server's row: those it changed, and the unchanged ones that
 * travel with them. Of a create, only what it sets on a row that is there already.
 */
export function appliedChanges(
  { together = [], insertSets }: Pick<WriteRules, 'together' | 'insertSets'>,
  { type, changes, modified }: Change,
): Record<string, unknown> {
  if (type === 'delete') return {};
  if (type === 'insert') return { ...insertSets?.(modified) };
  const travelling = together
    .filter((fields) => fields.some((field) => field in changes))
    .flat()
    .filter((field) => field in modified);
  return {
    ...changes,
    ...Object.fromEntries(travelling.map((field) => [field, modified[field]])),
  };
}

/**
 * A device makes the row only when it has none, so it believes every field is at its default:
 * what it sends are the fields it set otherwise. The rest are left as the server has them, which
 * another device may have changed.
 */
export function userSettingsCreateRequest(settings: object): UpdateUserSettings | null {
  const row = userSettingsSchema.parse(settings);
  const isDefault = (field: string, value: unknown) =>
    JSON.stringify(value) ===
    JSON.stringify(DEFAULT_USER_SETTINGS[field as keyof typeof DEFAULT_USER_SETTINGS]);
  return changedFields(
    updateUserSettingsSchema,
    Object.fromEntries(Object.entries(row).filter(([field, value]) => !isDefault(field, value))),
  );
}
