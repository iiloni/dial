import { Outlet, useRouter } from '@tanstack/react-router';
import { motion } from 'motion/react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { SignOutAccountHost } from '@/components/AccountSwitcher/SignOutAccountHost';
import { CellarSheets } from '@/components/CellarSheets/CellarSheets';
import { DetailHost, useDetailOpen } from '@/components/DetailHost/DetailHost';
import { Dock, SideDock } from '@/components/Dock/Dock';
import { MainPagePager } from '@/components/MainPagePager/MainPagePager';
import { PageBottomBlur } from '@/components/PageBottomBlur/PageBottomBlur';
import { PageTopBlur } from '@/components/PageTopBlur/PageTopBlur';
import { SyncHost } from '@/components/SyncHost/SyncHost';
import { TasteSheet } from '@/components/TasteQuestion/TasteSheet';
import { useSearchCellar } from '@/lib/cellarSearch';
import { detailAt, followDetail } from '@/lib/detailView';
import { noteFocus } from '@/lib/keepFocus';
import { onBeforeLayoutChange, useLayoutMode, useLayoutWatcher } from '@/lib/layout';
import { useDesktop } from '@/lib/media';
import { useOpenTab } from '@/lib/openTab';
import { pageBounceY, watchScrollBounce } from '@/lib/scrollBounce';
import { useShortcut } from '@/lib/shortcuts';
import { PaneGeometryContext, useDetailLayout } from '@/lib/splitView';
import { useStartBrew } from '@/lib/startBrew';

/**
 * What every signed-in page shows around its own content (ADR 0005), after Bounce's: the floating
 * dock, along the bottom or on its side at the left; the swipe pager; and the open bag, coffee,
 * grinder, brewer or brew (`DetailHost`), in a pane beside the page where the screen splits and in a
 * sheet over it where it cannot. `lib/layout.ts` decides between them, from the page's size alone.
 */
export function AppShell() {
  useLayoutWatcher();
  // What the address opens is there from the first render, so its pane does not slide in.
  const router = useRouter();
  useState(() => followDetail(detailAt(router.state.location)));
  const { side } = useLayoutMode();
  const desktop = useDesktop();
  const layout = useDetailLayout();
  const detailOpen = useDetailOpen();
  useEffect(watchScrollBounce, []);
  useFocusOverFolds(side);
  useShellShortcuts();
  // What a page needs to glide to its place beside the pane as the column takes its new width.
  const { space, split, detailWidth, shown } = layout;
  const geometry = useMemo(
    () => ({ space, covered: split ? detailWidth : 0, shown }),
    [space, split, detailWidth, shown],
  );
  return (
    <PaneGeometryContext value={geometry}>
      <a
        href="#main-content"
        className="sr-only top-2 left-2 z-[80] rounded-xl bg-popover focus:not-sr-only focus:fixed focus:p-3"
      >
        Skip to content
      </a>
      {/* Before the column, so its header and the pane sit over it. */}
      <PageTopBlur />
      <div className="flex min-h-dvh">
        {/*
          The page bounces off its scroll edges by `top`, which leaves its fixed header, the dock
          and their glass on the viewport where a transform would carry them. No transform or
          filter here for the same reason. It takes its width beside the pane at once, so the page
          lays out once; the page then glides to its place with the pane (`Page`).
        */}
        <motion.div
          data-page-column=""
          className="ml-[var(--dock-inline-space)] flex min-w-0 flex-1 flex-col overflow-x-clip"
          style={{
            position: 'relative',
            top: pageBounceY,
            paddingRight: shown ? detailWidth : 0,
          }}
        >
          <main
            id="main-content"
            tabIndex={-1}
            className="flex flex-1 flex-col pb-[var(--page-bottom)] outline-none"
          >
            <MainPagePager swipe={!desktop && !detailOpen}>
              <Outlet />
            </MainPagePager>
          </main>
        </motion.div>
      </div>
      {!side && <PageBottomBlur />}
      <DetailHost layout={layout} />
      {side ? <SideDock /> : <Dock />}
      <CellarSheets />
      <TasteSheet />
      <SignOutAccountHost />
      <SyncHost />
    </PaneGeometryContext>
  );
}

/** One dock takes the other's place as a phone folds or turns, and its focus with it. */
function useFocusOverFolds(side: boolean) {
  const restore = useRef<(() => void) | null>(null);
  useEffect(
    () =>
      onBeforeLayoutChange(() => {
        restore.current = noteFocus(document.body);
      }),
    [],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: Runs as the docks change places.
  useLayoutEffect(() => {
    restore.current?.();
    restore.current = null;
  }, [side]);
}

/** `1`, `2` and `3` open the main pages, `B` starts a brew and `/` searches. `DetailHost` has Escape. */
function useShellShortcuts() {
  const openTab = useOpenTab();
  useShortcut('1', () => openTab('/'));
  useShortcut('2', () => openTab('/cellar'));
  useShortcut('3', () => openTab('/insights'));
  useShortcut('b', useStartBrew());
  useShortcut('/', useSearchCellar());
}
