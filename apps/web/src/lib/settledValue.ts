import { useCallback, useEffect, useRef, useState } from 'react';
import { holdUpdateReload } from './useUpdateReloadBlocked';

/** Longer than a held stepper takes from one step to the next, and than most pauses in typing. */
const SETTLE_MS = 500;

/**
 * A setting whose control passes through many values on the way to one, such as a held stepper or
 * a time being typed. The control shows each at once, and `save` gets the last: once it has rested,
 * or before that when its control or the page goes away.
 */
export function useSettledValue<T>(value: T, save: (value: T) => void) {
  const [draft, setDraft] = useState<{ value: T } | null>(null);
  const waiting = useRef<{ value: T; timer: number; release: () => void } | null>(null);
  const latest = useRef({ value, save });
  latest.current = { value, save };

  const flush = useCallback(() => {
    const last = waiting.current;
    if (!last) return;
    window.clearTimeout(last.timer);
    waiting.current = null;
    last.release();
    setDraft(null);
    if (last.value !== latest.current.value) latest.current.save(last.value);
  }, []);

  useEffect(() => {
    const onHidden = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    document.addEventListener('visibilitychange', onHidden);
    // Before `lib/collections` asks whether everything is stored.
    window.addEventListener('beforeunload', flush, { capture: true });
    return () => {
      document.removeEventListener('visibilitychange', onHidden);
      window.removeEventListener('beforeunload', flush, { capture: true });
      flush();
    };
  }, [flush]);

  const change = useCallback(
    (next: T) => {
      window.clearTimeout(waiting.current?.timer);
      waiting.current = {
        value: next,
        timer: window.setTimeout(flush, SETTLE_MS),
        // An update must not reload the page in between.
        release: waiting.current?.release ?? holdUpdateReload(),
      };
      setDraft({ value: next });
    },
    [flush],
  );
  return [draft ? draft.value : value, change] as const;
}
