import { clearBrewDrafts } from './brewDraftKey';
import { clearBrewTimer } from './brewTimerKey';
import { clearCellarFilters } from './cellarFilters';
import { clearHistoryFilters } from './historyFilters';
import { deleteLocalDatabase, deleteOutbox } from './localStore';
import { clearSetupSkipped } from './setupSkipped';
import type { GoesOn } from './signOutMark';

let open: { userId: string; clear: (goesOn: GoesOn) => Promise<void> } | null = null;

/** Called with what this page has open, which only the page can close and delete. */
export function registerLocalData(userId: string, clear: (goesOn: GoesOn) => Promise<void>) {
  open = { userId, clear };
}

/**
 * Deletes what this device keeps for an account besides its session: its copy of the synced
 * data, its unsent writes, its brew timer, the brew it has not saved,
 * its filters and the setup steps it skipped. **Anything else an account keeps on the device is
 * deleted here too.** Signing out calls it, with new sign-ins as the same account held back until
 * it is done or takes too long. So it stops once the sign-out no longer `goesOn`, for which the caller
 * has just asked.
 * Rejects while another tab has the database open; that tab deletes it as it leaves, or else the
 * next page to load does (`finishSignOuts`).
 */
export async function clearLocalData(userId: string, goesOn: GoesOn) {
  clearBrewTimer(userId);
  clearBrewDrafts(userId);
  clearCellarFilters(userId);
  clearHistoryFilters(userId);
  clearSetupSkipped(userId);
  if (open?.userId === userId) return open.clear(goesOn);
  // Both are tried: what cannot be deleted must not keep the rest.
  const results = await Promise.allSettled([
    deleteOutbox(userId),
    deleteLocalDatabase(userId, goesOn),
  ]);
  const failed = results.find((result) => result.status === 'rejected');
  if (failed) throw failed.reason;
}
