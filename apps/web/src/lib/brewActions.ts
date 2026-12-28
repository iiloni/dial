import { toast } from 'sonner';
import { deleteBrew, restoreBrew } from './brews';
import { closeDetail, openedDetail } from './detailView';
import { haptics } from './haptics';
import { bags } from './synced/bags';
import { brewLogs } from './synced/brewLogs';
import { undoToast } from './undoToast';

/**
 * Deletes a brew at once. Its Undo brings back the brew, its weight and its caffeine. Each brew has a
 * toast of its own, so that deleting two in a row leaves both to undo.
 */
export function removeBrew(id: string) {
  const brew = brewLogs.get(id);
  if (!brew || brew.deletedAt !== null) return;
  if (openedDetail.get()?.id === id) closeDetail();
  deleteBrew(id);
  haptics.warning();
  undoToast(`brew-${id}`, `Deleted the brew of ${brew.snapshotCoffeeName}`, () => {
    // Its bag may have been deleted since, and the brew with it.
    if (brewLogs.has(id)) restoreBrew(id);
  });
}

/** Brings a brew back from the Trash. Its toast takes the place of the one that offered to. */
export function bringBackBrew(id: string) {
  const brew = brewLogs.get(id);
  // Restored on another device, or gone with its bag, a moment ago.
  if (!brew || brew.deletedAt === null) return;
  // A device that has just signed in can have a brew before its bag, which gives the weight.
  if (!bags.has(brew.bagId)) {
    toast('Its bag is still on the way. Try again in a moment.', { id: `brew-${id}` });
    return;
  }
  restoreBrew(id);
  haptics.success();
  undoToast(`brew-${id}`, `Restored the brew of ${brew.snapshotCoffeeName}`, () => {
    if (brewLogs.get(id)?.deletedAt !== null) return;
    if (openedDetail.get()?.id === id) closeDetail();
    deleteBrew(id);
  });
}
