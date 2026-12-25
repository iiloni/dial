import { useLiveQuery } from '@tanstack/react-db';
import { write } from './collections';
import { bars } from './synced/bars';

/** The signed-in user's bar, or undefined until it has synced to this device. */
export function useBar() {
  const { data, isLoading } = useLiveQuery((q) => q.from({ bar: bars }));
  return { bar: data?.[0], isLoading };
}

/** The zone the bar's dates are read in, on every device. */
export function setBarTimeZone(barId: string, timeZone: string) {
  return write(() => {
    bars.update(barId, (draft) => {
      draft.timeZone = timeZone;
    });
  });
}
