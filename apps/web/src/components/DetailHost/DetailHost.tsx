import { useNavigate, useRouter, useRouterState } from '@tanstack/react-router';
import { useMotionValueEvent } from 'motion/react';
import { Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { SheetFrame } from '@/components/BottomSheet/BottomSheet';
import { DetailPane } from '@/components/DetailPane/DetailPane';
import { DETAIL_TITLE_ID, DetailPlacementContext } from '@/components/DetailView/DetailView';
import { useBackHandler } from '@/lib/backButton';
import {
  closeDetail,
  connectDetailView,
  type Detail,
  detailAt,
  detailKey,
  detailOpener,
  detailSearch,
  followDetail,
  openedDetail,
} from '@/lib/detailView';
import { noteFocus } from '@/lib/keepFocus';
import { followScroll } from '@/lib/keepScroll';
import { onBeforeLayoutChange } from '@/lib/layout';
import { useShortcut } from '@/lib/shortcuts';
import { type DetailLayout, paneReveal } from '@/lib/splitView';
import { cn } from '@/lib/utils';
import { DETAIL_VIEWS } from './detailViews';

/** What opens over a view, such as a form or a question that was asked from it. */
const OVER = '[role="dialog"], [role="alertdialog"], [role="menu"]';

/**
 * Shows what the address of a main page opens (`lib/detailView.ts`): in the pane beside the page
 * where the screen splits, and in a sheet over it where it cannot (ADR 0005). Rendered once, by
 * the shell.
 *
 * Unfolding a phone turns the sheet into the pane. The view is rendered into an element of its
 * own, which moves from one to the other, so it is never mounted again: what was typed, a running
 * timer, the scroll and the focus are as they were.
 */
export function DetailHost({ layout }: { layout: Pick<DetailLayout, 'split' | 'detailWidth'> }) {
  const { split, detailWidth } = layout;
  const key = useOpenDetailKey();
  useDetailNavigation();
  // A sheet is a dialog, which closes on Escape by itself.
  useShortcut('Escape', closeDetail, split && key !== null);
  // Here rather than in the sheet, so that a fold leaves it below a dialog opened from the view.
  useBackHandler(key !== null, closeDetail);

  // A phone that folds with a form or a question open over the pane: the sheet is only drawn under
  // it, and becomes a dialog once that has closed (`SheetFrame`).
  const covered = useRef(false);
  const [placed, setPlaced] = useState({ split, behind: false });
  if (placed.split !== split) setPlaced({ split, behind: !split && covered.current });
  const { behind } = placed;

  // What is on screen: the open view, and the last one until it has slid away.
  const [held, setHeld] = useState({ key, swapped: false });
  if (key !== null && key !== held.key) setHeld({ key, swapped: held.key !== null });
  const release = useCallback(() => {
    setHeld({ key: null, swapped: false });
    setPlaced((now) => (now.behind ? { ...now, behind: false } : now));
  }, []);
  useMotionValueEvent(paneReveal, 'change', (reveal) => {
    if (split && reveal === 0 && key === null) release();
  });
  // A phone that folds while a view slides away takes what was sliding with it.
  const wasSplit = useRef(split);
  useEffect(() => {
    const changed = wasSplit.current !== split;
    wasSplit.current = split;
    if (key === null && (changed || (split && paneReveal.get() === 0))) release();
  }, [key, split, release]);

  const [host] = useState(() => {
    const element = document.createElement('div');
    element.className = 'flex min-h-0 flex-auto flex-col';
    return element;
  });
  const restore = useRef<(() => void) | null>(null);
  const keepPlace = useRef(() => {});
  // Moving the view loses its focus and its scroll.
  useEffect(() => {
    const scroll = followScroll(host);
    keepPlace.current = () => {
      const focus = noteFocus(host);
      restore.current = () => {
        scroll.restore();
        focus?.();
      };
    };
    const stop = onBeforeLayoutChange(() => {
      covered.current = document.querySelector(OVER) !== null;
      keepPlace.current();
    });
    return () => {
      stop();
      scroll.stop();
    };
  }, [host]);
  const place = useCallback(
    (container: HTMLElement | null) => {
      // Moving it to where it is would lose the focus all the same.
      if (!container || host.parentNode === container) return;
      container.append(host);
      restore.current?.();
      restore.current = null;
    },
    [host],
  );

  const waits = behind && key !== null;
  useEffect(() => {
    if (!waits) return;
    const look = () => {
      if (document.querySelector(OVER)) return;
      keepPlace.current();
      // At once, so that the focus which the closed one hands back is not lost in the move.
      flushSync(() => setPlaced({ split: false, behind: false }));
    };
    const observer = new MutationObserver(look);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [waits]);

  // The pane is part of the page rather than a dialog, so it takes the focus here when a view
  // opens, and hands it back to what opened it.
  const pane = useRef<HTMLElement>(null);
  const open = split && key !== null;
  useEffect(() => {
    if (!open) return;
    if (!host.contains(document.activeElement)) pane.current?.focus({ preventScroll: true });
    return () => {
      const active = document.activeElement;
      const lost = active === document.body || pane.current?.contains(active) !== false;
      if (openedDetail.get() === null && lost) focusOpener();
    };
  }, [open, host]);

  return (
    <>
      {split ? (
        held.key !== null && (
          <DetailPane open={key !== null} width={detailWidth}>
            <aside
              ref={pane}
              aria-labelledby={DETAIL_TITLE_ID}
              tabIndex={-1}
              className="flex h-full flex-col outline-none"
            >
              <div ref={place} className="contents" />
            </aside>
          </DetailPane>
        )
      ) : (
        <SheetFrame
          open={key !== null}
          onOpenChange={(next) => !next && closeDetail()}
          labelledBy={DETAIL_TITLE_ID}
          pull
          behind={behind}
          // One that turned into the pane is still open there.
          returnFocus={() => openedDetail.get() === null && focusOpener()}
          onClosed={release}
        >
          <div ref={place} className="contents" />
        </SheetFrame>
      )}
      {held.key !== null &&
        createPortal(
          <DetailPlacementContext value={split ? 'pane' : 'sheet'}>
            <div
              key={held.key}
              className={cn(
                'flex min-h-0 flex-auto flex-col',
                // Another view takes this one's place with a fade, not a slide.
                held.swapped && 'fade-in-0 animate-in duration-200',
              )}
            >
              <View viewKey={held.key} />
            </div>
          </DetailPlacementContext>,
          host,
        )}
    </>
  );
}

/** What the address opens, as text, so the same thing named again is the same value. */
function useOpenDetailKey() {
  const key = useRouterState({
    select: ({ location }) => {
      const detail = detailAt(location);
      return detail && detailKey(detail);
    },
  });
  useLayoutEffect(() => followDetail(key === null ? null : parseKey(key)), [key]);
  return key;
}

function useDetailNavigation() {
  const navigate = useNavigate();
  const router = useRouter();
  useLayoutEffect(
    () =>
      connectDetailView({
        show: (detail, { push }) =>
          void navigate({
            to: '.',
            search: (previous) => ({
              ...('view' in previous && { view: previous.view }),
              ...detailSearch(detail),
            }),
            state: (previous) => ({
              ...previous,
              detailPushed: detail !== null && (push || previous.detailPushed === true),
            }),
            replace: !push,
            resetScroll: false,
          }),
        back: () => router.history.back(),
        pushed: () => router.history.location.state.detailPushed === true,
      }),
    [navigate, router],
  );
}

function focusOpener() {
  const opener = detailOpener();
  if (opener?.isConnected) opener.focus({ preventScroll: true });
}

function parseKey(key: string): Detail {
  const [kind, id] = key.split(':');
  return { kind, id } as Detail;
}

function View({ viewKey }: { viewKey: string }) {
  const { kind, id } = parseKey(viewKey);
  const Open = DETAIL_VIEWS[kind];
  return (
    <Suspense fallback={null}>
      <Open id={id} />
    </Suspense>
  );
}

/** Whether something is open, for what the shell does around it. */
export const useDetailOpen = () => openedDetail.use() !== null;
