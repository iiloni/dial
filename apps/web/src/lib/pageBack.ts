import { useNavigate, useRouter } from '@tanstack/react-router';
import { useCallback } from 'react';
import { lastMainPage } from './dockState';
import { returnSearch } from './pageView';

/**
 * Leaves a page that is not one of the main three, such as Settings or the brew logger, for the
 * page it was opened from. One opened from its address leads to the main page last open.
 */
export function usePageBack() {
  const router = useRouter();
  const navigate = useNavigate();
  return useCallback(() => {
    if (router.history.canGoBack()) {
      router.history.back();
      return;
    }
    const to = lastMainPage.get();
    void navigate({ to, search: returnSearch(to), replace: true });
  }, [router, navigate]);
}
