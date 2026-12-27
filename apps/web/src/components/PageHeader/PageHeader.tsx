import { Link, useRouterState } from '@tanstack/react-router';
import { Settings } from 'lucide-react';
import {
  animate,
  type MotionValue,
  motion,
  useMotionValue,
  useMotionValueEvent,
  useReducedMotion,
  useScroll,
  useTransform,
} from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AccountSwitcher } from '@/components/AccountSwitcher/AccountSwitcher';
import { BrandLockup } from '@/components/BrandLockup/BrandLockup';
import { Hint } from '@/components/Hint/Hint';
import { PageColumnLayer } from '@/components/PageColumnLayer/PageColumnLayer';
import { usePageTopBlur } from '@/components/PageTopBlur/PageTopBlur';
import { SyncIndicator } from '@/components/SyncIndicator/SyncIndicator';
import { pageMeasure, useLayoutMode } from '@/lib/layout';
import { springs } from '@/lib/motion';
import { usePageSurface } from '@/lib/pageSurface';
import { pageBounceY } from '@/lib/scrollBounce';
import { DEFAULT_SETTINGS_PATH, isSettingsPath } from '@/lib/settings';
import { useHeaderGutterShift } from '@/lib/splitView';
import { cn } from '@/lib/utils';

/**
 * The scroll at which the title leaves for its corner. Until then it rides the page, so the
 * content below keeps its place under it and a nudge (or the start of a system swipe) leaves
 * the header as it is.
 */
const TITLE_COLLAPSE_AT = 20;

/** The title's measures in CSS pixels, at the browser's font size and the phone's. */
function titleMeasures({ width, rem, zoom }: { width: number; rem: number; zoom: number }) {
  const text = rem * zoom;
  return {
    /** How far below the header's row the large title rests. */
    restY: 4.125 * rem,
    /**
     * The large title's size. A very large font stops where the longest title still fits, and
     * where it would reach what is below. Text sizes are before the zoom, which comes on top.
     */
    size: Math.min(2.625 * text, 3.5 * rem, width * 0.14) / zoom,
    /** In the header's row from the start, where the page is short. It stays clear of what is under the row. */
    shortSize:
      Math.min(2.25 * rem, Math.max(1.0625 * text, Math.min(1.625 * text, width * 0.07))) / zoom,
    /** The title pill's text size, side padding and place. */
    pillSize: 1.0625 * rem,
    pillPadding: 0.875 * rem,
    pillLeft: 0.75 * rem,
  };
}

const slide = { ...springs.smooth, visualDuration: 0.3 };
// The title turns the corner instead of cutting it: it moves aside before it rises into the
// row, and drops out of the row before it moves back.
const lead = { ...slide, delay: 0 };
const follow = { ...slide, delay: 0.1 };

/**
 * The header of every page, Catch's: a fixed header whose large centred title moves into the
 * top left corner as a glass pill once the page has scrolled a little, taking the brand's
 * place there (on a short page it is there from the start), with the page's controls in a toolbar at the top right. The controls keep to the
 * page column; the blur behind them spans the screen (`PageTopBlur`).
 */
export function PageHeader({
  title,
  offsetY,
}: {
  title: string;
  /** How far a pull that closes the page has moved it, which the header rides (`Page`). */
  offsetY?: MotionValue<number>;
}) {
  const measures = titleMeasures(pageMeasure.use());
  const pageSurface = usePageSurface();
  const { scrollY: windowScrollY } = useScroll();
  const scrollY = pageSurface?.scrollY ?? windowScrollY;
  const reducedMotion = useReducedMotion();
  const scrollAnimation = useRef<ReturnType<typeof animate> | null>(null);
  // Not `window.scrollY`: on mount it still holds the previous page's scroll until the router
  // resets it, and `scrollY` would never report a change to correct it.
  const [scrolled, setScrolled] = useState(() => scrollY.get() >= TITLE_COLLAPSE_AT);
  useMotionValueEvent(scrollY, 'change', (latest) => setScrolled(latest >= TITLE_COLLAPSE_AT));
  // A short page has no height for a title of its own row, so it starts out in the corner.
  const { short } = useLayoutMode();
  const collapsed = scrolled || short;
  const across = collapsed ? lead : follow;
  // `MotionConfig` holds only transforms still, and the title moves by its place and its size.
  const titleSlide = reducedMotion
    ? { duration: 0 }
    : {
        ...slide,
        left: across,
        x: across,
        marginLeft: across,
        fontSize: across,
        paddingInline: across,
      };
  // How far the title has risen into its corner, from 0 riding the page to 1 in the row.
  const rise = useMotionValue(collapsed ? 1 : 0);
  useEffect(() => {
    const target = collapsed ? 1 : 0;
    if (reducedMotion) return rise.jump(target);
    const animation = animate(rise, target, { ...(collapsed ? follow : lead), restDelta: 0.001 });
    return () => animation.stop();
  }, [collapsed, reducedMotion, rise]);
  // The expanded title follows the page, its bounce off the top included; only the move into
  // the corner is animated. It is a mix of the two places rather than an offset added to the
  // page's: a fling that leaves the top 20 px in a frame would otherwise drop the title as far
  // at once, as it turns back from a pill.
  const titleY = useTransform(() => {
    const riding = measures.restY - Math.min(Math.max(scrollY.get(), 0), TITLE_COLLAPSE_AT);
    return riding * (1 - rise.get()) + Math.max(pageBounceY.get(), 0);
  });
  // What sits in the left corner stays over the page's edge while the detail pane slides, as
  // the title's pill does once it is there; the centred title keeps to the middle.
  const cornerShift = useHeaderGutterShift();
  const titleShift = useTransform(() => (collapsed ? cornerShift.get() : 0));
  // The blur under the header spans the screen beside the column (`PageTopBlur`), so only the page
  // on screen drives it.
  usePageTopBlur(pageSurface?.active ?? true, scrolled);

  useEffect(() => {
    const stop = () => scrollAnimation.current?.stop();
    const events = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;
    for (const event of events) window.addEventListener(event, stop, { passive: true });
    return () => {
      stop();
      for (const event of events) window.removeEventListener(event, stop);
    };
  }, []);

  function scrollToTop() {
    scrollAnimation.current?.stop();
    if (reducedMotion) {
      window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }
    // Native smooth scrolling takes longer the further down the page is.
    scrollAnimation.current = animate(window.scrollY, 0, {
      duration: 0.18,
      ease: 'easeOut',
      onUpdate: (top) => window.scrollTo({ top, behavior: 'instant' }),
    });
  }

  const header = (
    <PageColumnLayer>
      <motion.header
        data-page-header=""
        className="pointer-events-auto absolute inset-x-0 top-0 pt-[var(--safe-top)]"
        style={{ x: pageSurface?.x, y: offsetY }}
      >
        <div className="mx-auto max-w-7xl pr-[var(--page-safe-right)] pl-[var(--page-safe-left)]">
          <div className="@container relative h-[var(--header-height)]">
            {/* Fixed, not in the page: scrolling would carry it under the system status bar. */}
            <motion.div
              className="pointer-events-none absolute top-1 left-3 flex h-[3.125rem] origin-left items-center"
              style={{ x: cornerShift }}
              initial={false}
              animate={{
                opacity: collapsed ? 0 : 1,
                scale: collapsed ? 0.85 : 1,
              }}
              transition={collapsed ? { duration: 0.16 } : slide}
              aria-hidden={collapsed}
            >
              <span className="hidden @min-[18rem]:block">
                <BrandLockup iconSize={28} />
              </span>
            </motion.div>
            <motion.div
              className="pointer-events-none absolute inset-x-0 top-1 h-[3.125rem]"
              style={{ x: titleShift, y: titleY }}
            >
              <motion.div
                className={cn(
                  'absolute flex h-full items-center rounded-[var(--dock-radius)]',
                  // In the row it leaves the toolbar its place, at any font size.
                  collapsed
                    ? 'max-w-[calc(100%-var(--header-tools)-1.75rem)] @min-[26.7rlh]:max-w-[calc(100%-var(--header-tools-worded)-1.75rem)]'
                    : 'max-w-[calc(100%-1.5rem)]',
                )}
                initial={false}
                // `x` stays in percent and the corner's inset is a margin: Motion cannot interpolate
                // between pixels and percent, and the title shot past the centre on its way back.
                animate={{
                  left: collapsed ? '0%' : '50%',
                  x: collapsed ? '0%' : '-50%',
                  marginLeft: collapsed ? measures.pillLeft : 0,
                  fontSize: scrolled
                    ? measures.pillSize
                    : short
                      ? measures.shortSize
                      : measures.size,
                  paddingInline: collapsed ? measures.pillPadding : 0,
                }}
                transition={titleSlide}
              >
                <motion.span
                  aria-hidden
                  className="glass absolute inset-0 rounded-[var(--dock-radius)]"
                  initial={false}
                  animate={{ opacity: scrolled ? 1 : 0 }}
                  transition={slide}
                />
                {/* The tight tracking also takes from the last letter, which `truncate` would cut. */}
                <h1 className="relative min-w-0 truncate px-[0.05em] py-1 font-display font-extrabold leading-none tracking-[-0.03em]">
                  {title}
                </h1>
                <button
                  type="button"
                  aria-label="Scroll to top"
                  disabled={!scrolled}
                  className="pointer-events-auto absolute inset-0 rounded-[var(--dock-radius)] outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none"
                  onClick={scrollToTop}
                />
              </motion.div>
            </motion.div>
            <HeaderToolbar glass={scrolled} />
          </div>
        </div>
      </motion.header>
    </PageColumnLayer>
  );
  return (
    <>
      {pageSurface
        ? pageSurface.headerHost && createPortal(header, pageSurface.headerHost)
        : header}
      <div
        aria-hidden
        className="h-[calc(var(--safe-top)+var(--header-height)+4rem)] short:h-[calc(var(--safe-top)+var(--header-height))]"
      />
    </>
  );
}

/**
 * What every page offers in the header's top right corner: Settings and the account, after what
 * keeps changes from the server, if anything does. Flat on the page at rest, they gain glass with
 * the title's pill.
 */
function HeaderToolbar({ glass }: { glass: boolean }) {
  const inSettings = useRouterState({
    select: ({ location }) => isSettingsPath(location.pathname),
  });
  return (
    <div className="absolute top-1 right-3 flex h-[3.125rem] items-center gap-1 rounded-[var(--dock-radius)] p-1">
      <motion.span
        aria-hidden
        className="glass absolute inset-0 rounded-[var(--dock-radius)]"
        initial={false}
        animate={{ opacity: glass ? 1 : 0 }}
        transition={slide}
      />
      <SyncIndicator />
      <Hint label="Settings" side="bottom">
        <Link
          to={DEFAULT_SETTINGS_PATH}
          // From one of its other pages too, Back leaves Settings in one step.
          replace={inSettings}
          aria-label="Settings"
          className={cn(
            'relative flex size-11 items-center justify-center rounded-full outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring',
            'aria-[current=page]:bg-foreground/[0.07]',
          )}
        >
          <Settings className="size-5" aria-hidden />
        </Link>
      </Hint>
      <span className="relative">
        <AccountSwitcher />
      </span>
    </div>
  );
}
