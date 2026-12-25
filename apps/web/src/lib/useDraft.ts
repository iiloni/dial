import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { haptics } from './haptics';
import { holdUpdateReload } from './useUpdateReloadBlocked';

/** The toast that a form was closed. What reopens the form dismisses it when it goes itself. */
export const discardedToast = (kind: string) => `discarded-${kind}`;

/**
 * What a form in a sheet holds. While it differs from what it started as, an update does not reload
 * the app. Closing the form then does not ask: `discard` says that it is gone, with Undo, which
 * gets the draft to open the form with again. Forms of one `kind` share that toast.
 */
export function useDraft<T extends object>(start: T, restored?: T, kind = 'draft') {
  const id = discardedToast(kind);
  const [first] = useState(start);
  const [draft, setDraft] = useState(restored ?? start);
  const isChanged = JSON.stringify(draft) !== JSON.stringify(first);
  const [done, setDone] = useState(false);
  // Only the last form that was closed can come back: its Undo would take the place of this one.
  useEffect(() => {
    toast.dismiss(id);
  }, [id]);
  useEffect(() => (isChanged && !done ? holdUpdateReload() : undefined), [isChanged, done]);
  return {
    draft,
    change: (changes: Partial<T>) => setDraft((now) => ({ ...now, ...changes })),
    /** Once it is saved or left. */
    finish: () => setDone(true),
    discard: (said: string, reopen: (draft: T) => void) => {
      setDone(true);
      if (!isChanged) return;
      toast(said, {
        id,
        duration: 8000,
        action: {
          label: 'Undo',
          onClick: () => {
            haptics.selection();
            reopen(draft);
          },
        },
      });
    },
  };
}
