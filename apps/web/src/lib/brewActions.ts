import { deleteBrew, restoreBrew } from './brews';
import { closeDetail, openedDetail } from './detailView';
import { haptics } from './haptics';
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
  haptics.success();
  undoToast(`brew-${id}`, `Deleted the brew of ${brew.snapshotCoffeeName}`, () => {
    // Its bag may have been deleted since, and the brew with it.
    if (brewLogs.has(id)) restoreBrew(id);
  });
}
