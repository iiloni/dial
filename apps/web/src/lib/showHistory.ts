import { useNavigate, useRouter } from '@tanstack/react-router';
import { useCallback } from 'react';
import { getSignedInUser } from './auth';
import { historyFiltersKey } from './historyFilters';
import { type HistoryFilters, NO_HISTORY_FILTERS } from './historyView';
import { writePreference } from './storage';

/** Opens the History tab with only these filters on, such as those of one bag. */
export function useShowHistory() {
  const navigate = useNavigate();
  const router = useRouter();
  return useCallback(
    (filters: Partial<HistoryFilters>) => {
      writePreference(historyFiltersKey(getSignedInUser()?.id ?? ''), {
        ...NO_HISTORY_FILTERS,
        ...filters,
      });
      // At its top: where the page was left, which the pager goes back to, was in another list.
      const stop = router.subscribe('onRendered', () => {
        stop();
        queueMicrotask(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      });
      void navigate({ to: '/insights', search: { view: 'history' } });
    },
    [navigate, router],
  );
}
