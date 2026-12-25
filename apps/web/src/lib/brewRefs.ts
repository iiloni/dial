import { brewLogs } from './synced/brewLogs';
import { caffeineEntries } from './synced/caffeineEntries';

/**
 * What becomes of brews when something they name is deleted, as the server does it (its
 * `lib/brewRefs.ts`). Call the ones that change brews inside `predict`.
 */

/** Whether a brew that is not deleted was made with it. Then it can be archived, not deleted. */
export const hasBrews = (what: 'bagId' | 'brewerId' | 'grinderId', id: string) =>
  [...brewLogs.values()].some((brew) => brew[what] === id && brew.deletedAt === null);

/** The server refuses it, which offline shows only later. */
export function refuseWhileBrewed(what: 'bagId' | 'brewerId' | 'grinderId', id: string) {
  if (hasBrews(what, id)) throw new Error('It still has brews.');
}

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
