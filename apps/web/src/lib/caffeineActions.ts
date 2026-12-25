import type { CaffeinePreset } from '@dial/shared';
import { addCaffeineEntry, deleteCaffeineEntry } from './caffeine';
import { mgText } from './caffeineText';
import { haptics } from './haptics';
import { caffeineEntries } from './synced/caffeineEntries';
import { undoToast } from './undoToast';

/** Logs a drink from outside as drunk now, with Undo. */
export function drinkPreset({ label, caffeineMg }: CaffeinePreset) {
  const id = addCaffeineEntry({
    source: 'preset',
    label,
    caffeineMg,
    consumedAt: new Date().toISOString(),
  });
  haptics.success();
  // Each has a toast of its own: two teas in a row can both be undone.
  undoToast(`caffeine-${id}`, `Added ${label}, ${mgText(caffeineMg)}`, () => {
    if (caffeineEntries.get(id)?.deletedAt === null) deleteCaffeineEntry(id);
  });
}
