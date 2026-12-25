import { useNavigate, useRouterState } from '@tanstack/react-router';
import { type RefObject, useCallback, useEffect } from 'react';
import { detailSearch, openedDetail } from './detailView';
import { tabPathOf } from './dockState';
import { createStore } from './store';

/** When the search was asked for, in epoch milliseconds. 0 once it has the focus. */
const asked = createStore(0);

/** Long enough for the page to open. A search that has nothing to search does not wait for it. */
const WAIT_MS = 3000;

/** Opens the Cellar on its search: the `/` key (docs/spec.md, "Platform"). */
export function useSearchCellar() {
  const navigate = useNavigate();
  const active = useRouterState({ select: ({ location }) => tabPathOf(location.pathname) });
  return useCallback(() => {
    asked.set(Date.now());
    void navigate({
      to: '/cellar',
      search: active === null ? {} : detailSearch(openedDetail.get()),
      replace: active !== null,
    });
  }, [active, navigate]);
}

/** Gives the field the focus when the search is asked for, now or just before it was there. */
export function useAskedSearch(field: RefObject<HTMLInputElement | null>) {
  const at = asked.use();
  useEffect(() => {
    if (at === 0) return;
    asked.set(0);
    if (Date.now() - at < WAIT_MS) field.current?.focus();
  }, [at, field]);
}
