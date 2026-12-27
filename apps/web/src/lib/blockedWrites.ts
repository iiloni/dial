import type { PendingMutation } from '@tanstack/react-db';
import type { Synced } from './syncedCollection';
import type { BlockedChange } from './syncStatus';

// A change that something in front of the server keeps refusing holds up those behind it, until it
// gets through or the user discards it. How it is told from one that the server refuses, and what
// goes with it: docs/sync.md, "Blocked changes".

/** Something in front of the server refused a write, which says nothing about the write itself. */
export class BlockedError extends Error {
  constructor() {
    super('Refused on the way to the server');
  }
}

/** Names a blocked change, and what was done, for the user to tell which one it is. */
export function describeChange(
  { type, original, modified, changes }: PendingMutation,
  { title, insertSets }: Pick<Synced, 'title' | 'insertSets'>,
): Omit<BlockedChange, 'id'> {
  const isDeleted = type === 'delete' || Boolean((changes as { deletedAt?: unknown }).deletedAt);
  return {
    title: title(type === 'delete' ? original : modified),
    // A create that may find its row there is an edit to whoever made it.
    kind: isDeleted ? 'deleted' : type === 'insert' && !insertSets ? 'made' : 'changed',
  };
}

/** Whether a row will never be, since the change that made it is discarded. */
export type IsGone = (collectionId: string, key: unknown) => boolean;

const valueAt = (row: unknown, path: string) =>
  path
    .split('.')
    .reduce<unknown>((value, field) => (value as Record<string, unknown> | null)?.[field], row);

/** The fields among `names` with which a change names a row that is gone. */
const goneIn = (names: Readonly<Record<string, string>> = {}, fields: object, isGone: IsGone) =>
  Object.keys(names).filter((path) => {
    const [key, collectionId] = [valueAt(fields, path), names[path]];
    return typeof key === 'string' && collectionId !== undefined && isGone(collectionId, key);
  });

const fieldsOf = ({ type, modified, changes }: PendingMutation): object =>
  type === 'insert' ? modified : changes;

/** Whether the server would refuse a change, or do nothing for it, without the rows that are gone. */
export function isLostWithout(
  mutation: PendingMutation,
  { needs, insertSets }: Pick<Synced, 'needs' | 'insertSets'>,
  isGone: IsGone,
) {
  const { type, collection, key } = mutation;
  // Some rows the server makes with any change to them.
  if (type !== 'insert' && !insertSets && isGone(collection.id, key)) return true;
  return type !== 'delete' && goneIn(needs, fieldsOf(mutation), isGone).length > 0;
}

/** Takes the rows that are gone out of a change that can do without, as the server would. */
export function forgetGone(
  mutation: PendingMutation,
  { mentions }: Pick<Synced, 'mentions'>,
  isGone: IsGone,
) {
  if (mutation.type === 'delete') return false;
  const fields = goneIn(mentions, fieldsOf(mutation), isGone);
  if (fields.length === 0) return false;
  const none = Object.fromEntries(fields.map((field) => [field, null]));
  Object.assign(mutation, {
    modified: { ...mutation.modified, ...none },
    changes: { ...mutation.changes, ...none },
  });
  return true;
}
