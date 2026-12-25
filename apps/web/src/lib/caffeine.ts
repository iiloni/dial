import {
  createCaffeineEntrySchema,
  notAfterNow,
  suitsEntry,
  type UpdateCaffeineEntry,
  updateCaffeineEntrySchema,
} from '@dial/shared';
import { eq, useLiveQuery } from '@tanstack/react-db';
import { uuidv7 } from 'uuidv7';
import { getSignedInUser } from './auth';
import { write } from './collections';
import { sinceFlag } from './flags';
import { type New, newRow } from './newRow';
import { caffeineEntries } from './synced/caffeineEntries';

/**
 * What the user drank, brews and outside drinks alike, newest first and **with the deleted ones**,
 * which the engine leaves out itself.
 */
export function useCaffeineEntries() {
  const { data, isLoading } = useLiveQuery((q) =>
    q
      .from({ entry: caffeineEntries })
      .orderBy(({ entry }) => entry.consumedAt, 'desc')
      .orderBy(({ entry }) => entry.id, 'desc'),
  );
  return { entries: data, isLoading };
}

/** One drink. A brew's has the brew's id, and is not there for a brew of another member. */
export function useCaffeineEntry(id: string) {
  const { data, isLoading } = useLiveQuery(
    (q) => q.from({ entry: caffeineEntries }).where(({ entry }) => eq(entry.id, id)),
    [id],
  );
  return { entry: data?.[0], isLoading };
}

/** Adds a drink from outside. Returns its id. A brew's entry is made by `logBrew`. */
export function addCaffeineEntry(values: New<typeof createCaffeineEntrySchema>) {
  const userId = getSignedInUser()?.id;
  if (!userId) throw new Error('Nobody is signed in.');
  const entry = createCaffeineEntrySchema.parse({ ...values, id: uuidv7() });
  const consumedAt = notAfterNow(entry.consumedAt, new Date());
  write(() =>
    caffeineEntries.insert({
      ...entry,
      consumedAt,
      userId,
      brewLogId: null,
      deletedAt: null,
      ...newRow(),
    }),
  );
  return entry.id;
}

/**
 * Changes a drink, or deletes it and brings it back with `deleted`. A brew's entry takes only
 * `servings`: the rest follows the brew, and 0 is one made for somebody else.
 */
export function updateCaffeineEntry(id: string, values: UpdateCaffeineEntry) {
  const changes = updateCaffeineEntrySchema.parse(values);
  const entry = caffeineEntries.get(id);
  if (entry && !suitsEntry(entry, changes))
    throw new Error('Of a brew’s caffeine only the servings can be changed.');
  const { deleted, consumedAt, ...rest } = changes;
  return write(() =>
    caffeineEntries.update(id, (draft) => {
      Object.assign(draft, rest);
      if (consumedAt !== undefined) draft.consumedAt = notAfterNow(consumedAt, new Date());
      if (deleted !== undefined) draft.deletedAt = sinceFlag(deleted, draft.deletedAt);
    }),
  );
}

export const deleteCaffeineEntry = (id: string) => updateCaffeineEntry(id, { deleted: true });
export const restoreCaffeineEntry = (id: string) => updateCaffeineEntry(id, { deleted: false });
