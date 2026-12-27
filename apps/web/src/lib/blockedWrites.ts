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
  mutation: PendingMutation,
  { title, insertSets }: Pick<Synced, 'title' | 'insertSets'>,
): Omit<BlockedChange, 'id'> {
  const { type, original, modified } = mutation;
  return {
    title: title(type === 'delete' ? original : modified),
    // A create that may find its row there is an edit to whoever made it.
    kind: deletes(mutation) ? 'deleted' : type === 'insert' && !insertSets ? 'made' : 'changed',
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

/** The rows a change left as they were, by `globalKey`, as far as `forgetGone` has set them. */
export type Forgotten = Map<string, Record<string, unknown>>;

/**
 * Takes the rows that are gone out of a change that can do without, and out of the row it was made
 * on, which an earlier change may have pointed to one. Give the changes in their order. Returns
 * whether there was one: an edit can have nothing left to send then.
 */
export function forgetGone(
  mutation: PendingMutation,
  { mentions = {} }: Pick<Synced, 'mentions'>,
  isGone: IsGone,
  forgotten: Forgotten,
) {
  const { type, globalKey } = mutation;
  if (type === 'delete') return false;
  const before = forgotten.get(globalKey) ?? {};
  const original: Record<string, unknown> = { ...mutation.original };
  const modified: Record<string, unknown> = { ...mutation.modified };
  const changes: Record<string, unknown> = { ...mutation.changes };
  const left = { ...before };
  let found = false;
  for (const [field, { in: collectionId, follows = [], keepsOld }] of Object.entries(mentions)) {
    const isIn = (row: object) => goneIn({ [field]: collectionId }, row, isGone).length > 0;
    const fields = [field, ...follows];
    if (isIn(original)) {
      found = true;
      for (const each of fields) original[each] = before[each] ?? null;
    }
    if (!isIn(modified)) continue;
    found = true;
    const isSet = field in changes;
    for (const each of fields) {
      left[each] = isSet && !(keepsOld && type === 'update') ? null : (original[each] ?? null);
      modified[each] = left[each];
      if (!isSet) continue;
      if (keepsOld && type === 'update') delete changes[each];
      else changes[each] = null;
    }
  }
  if (!found) return false;
  forgotten.set(globalKey, left);
  Object.assign(mutation, { modified, changes, ...(type === 'update' && { original }) });
  return true;
}

/** Whether a change leaves its row deleted, for good or until it is restored. */
const deletes = ({ type, changes }: PendingMutation) =>
  type === 'delete' || Boolean((changes as { deletedAt?: unknown }).deletedAt);

/**
 * The rows that stay where they were since the change that deleted or moved them is discarded. The
 * server does not delete what they hold, though a later change could count on it.
 */
export function rowsThatStay() {
  const rows = new Map<string, { row: object; holds: Readonly<Record<string, string>> }>();
  const isAboutHeld = (mutation: PendingMutation, holds: Readonly<Record<string, string>>) =>
    deletes(mutation) || Object.keys(holds).some((field) => field in mutation.changes);
  return {
    /** A change that is undone. */
    undone(mutation: PendingMutation, { holds = {} }: Pick<Synced, 'holds'>) {
      const { type, globalKey, original } = mutation;
      if (type === 'insert' || !isAboutHeld(mutation, holds)) return;
      if (!(original as { deletedAt?: unknown }).deletedAt)
        rows.set(globalKey, { row: original, holds });
    },
    /** A later one that is still made. */
    made(mutation: PendingMutation) {
      const stays = rows.get(mutation.globalKey);
      if (!stays) return;
      if (deletes(mutation)) rows.delete(mutation.globalKey);
      else Object.assign(stays, { row: { ...stays.row, ...mutation.changes } });
    },
    /** Whether the server would refuse this one for them. */
    refuse: ({ type, collection, key }: PendingMutation) =>
      type === 'delete' &&
      [...rows.values()].some(({ row, holds }) =>
        Object.entries(holds).some(
          ([field, id]) => id === collection.id && valueAt(row, field) === key,
        ),
      ),
  };
}
