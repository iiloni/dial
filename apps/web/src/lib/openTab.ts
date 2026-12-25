import { useNavigate, useRouterState } from '@tanstack/react-router';
import { useCallback } from 'react';
import { closeDetail, detailSearch, openedDetail } from './detailView';
import { type TabPath, tabPathOf } from './dockState';
import { returnSearch } from './pageView';

/**
 * Opens a main page on the tab it was left on, for the dock and the keyboard alike.
 *
 * Tabs replace history, so the back gesture leaves the app instead of cycling tabs. From Settings a
 * tab is a way back, which Back should undo. What is open in the pane beside the page stays open
 * beside the next one, and Back then returns to the page it was opened on. The open page's own tab
 * closes it.
 */
export function useOpenTab() {
  const navigate = useNavigate();
  const active = useRouterState({ select: ({ location }) => tabPathOf(location.pathname) });
  return useCallback(
    (path: TabPath) => {
      if (path === active) {
        closeDetail();
        return;
      }
      void navigate({
        to: path,
        search: {
          ...returnSearch(path),
          ...(active !== null && detailSearch(openedDetail.get())),
        },
        replace: active !== null,
      });
    },
    [active, navigate],
  );
}
