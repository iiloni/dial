import { clearBrewDrafts } from './brewDraftKey';
import { clearBrewTimer } from './brewTimerKey';
import { clearCellarFilters } from './cellarFilters';
import { clearHistoryFilters } from './historyFilters';
import { deleteLocalDatabase, deleteOutbox } from './localStore';
import { clearSetupSkipped } from './setupSkipped';

let open: { userId: string; clear: () => Promise<void> } | null = null;

/** Called with what this page has open, which only the page can close and delete. */
export function registerLocalData(userId: string, clear: () => Promise<void>) {
  open = { userId, clear };
}

/**
 * Deletes what this device keeps for an account besides its session: its copy of the synced
 * data, its unsent writes, its brew timer, the brew it has not saved,
 * its filters and the setup steps it skipped. **Anything else an account keeps on the device is
 * deleted here too.** Signing out calls it, with new sign-ins as the same account held back until
 * it is done.
 * Rejects while another tab has the database open; that tab deletes it as it leaves, or else the
 * next page to load does (`finishSignOuts`).
 */
export async function clearLocalData(userId: string) {
  clearBrewTimer(userId);
  clearBrewDrafts(userId);
  clearCellarFilters(userId);
  clearHistoryFilters(userId);
  clearSetupSkipped(userId);
  if (open?.userId === userId) return open.clear();
  // Both are tried: what cannot be deleted must not keep the rest.
  const results = await Promise.allSettled([deleteOutbox(userId), deleteLocalDatabase(userId)]);
  const failed = results.find((result) => result.status === 'rejected');
  if (failed) throw failed.reason;
}
