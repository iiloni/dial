import { toast } from 'sonner';
import { haptics } from './haptics';

/** Long enough to find Undo with a scoop in the other hand. */
const UNDO_MS = 8000;

/** Says what was done, with Undo. A toast takes the place of the one with the same `id`. */
export function undoToast(id: string, said: string, undo: () => void) {
  toast(said, {
    id,
    duration: UNDO_MS,
    action: {
      label: 'Undo',
      onClick: () => {
        haptics.selection();
        undo();
      },
    },
  });
}
