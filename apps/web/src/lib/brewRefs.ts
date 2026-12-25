import { brewLogs } from './synced/brewLogs';
import { caffeineEntries } from './synced/caffeineEntries';

/**
 * What becomes of brews when something they name is deleted. Call these inside `predict`: the
 * server does the same (its `lib/brewRefs.ts`). It refuses to delete what a brew that is not
 * deleted was made with, but for a portion.
 */

/** Takes a grinder or portion that goes out of the brews that name it. */
export function forgetInBrews(what: 'grinderId' | 'freezeIntervalId', id: string) {
  for (const brew of [...brewLogs.values()])
    if (brew[what] === id)
      brewLogs.update(brew.id, (draft) => {
        draft[what] = null;
      });
}

/** Removes the deleted brews of a bag or brewer that goes, with their caffeine entries. */
export function removeBrewsOf(what: 'bagId' | 'brewerId', id: string) {
  const brews = [...brewLogs.values()];
  const removed = new Set(
    brews.filter((brew) => brew[what] === id && brew.deletedAt !== null).map((brew) => brew.id),
  );
  for (const brew of brews)
    if (!removed.has(brew.id) && removed.has(brew.previousBrewId ?? ''))
      brewLogs.update(brew.id, (draft) => {
        draft.previousBrewId = null;
      });
  for (const each of removed) {
    brewLogs.delete(each);
    if (caffeineEntries.has(each)) caffeineEntries.delete(each);
  }
}
