import { Link, useNavigate, useRouterState } from '@tanstack/react-router';
import {
  Bean,
  ChartColumn,
  Check,
  ChevronLeft,
  Coffee,
  type LucideIcon,
  Play,
  Plus,
  Timer,
} from 'lucide-react';
import {
  AnimatePresence,
  animate,
  type MotionValue,
  motion,
  useMotionValue,
  useReducedMotion,
  useTransform,
} from 'motion/react';
import {
  type PointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  SettingsTabPicker,
  SettingsTabSelector,
} from '@/components/SettingsTabPicker/SettingsTabPicker';
import { TimerDigits } from '@/components/TimerDigits/TimerDigits';
import { useBackHandler } from '@/lib/backButton';
import { isRunning } from '@/lib/brewClock';
import { useUnfinishedBrew } from '@/lib/brewDraft';
import { brewAction, isBrewPath } from '@/lib/brewPage';
import { useBrewTimer } from '@/lib/brewTimer';
import { openedDetail } from '@/lib/detailView';
import { dockScrollProgress, useDockScroll } from '@/lib/dockScroll';
import {
  lastMainPage,
  pageSwipePosition,
  TAB_PATHS,
  type TabPath,
  tabPathOf,
} from '@/lib/dockState';
import { haptics } from '@/lib/haptics';
import { useElementWidth } from '@/lib/media';
import { springs } from '@/lib/motion';
import { useOpenTab } from '@/lib/openTab';
import { usePageBack } from '@/lib/pageBack';
import { remInPixels } from '@/lib/rem';
import { isSettingsPath, type SettingsPath, settingsPageFor, useAdminAccess } from '@/lib/settings';
import { useSettingsSwipeY } from '@/lib/settingsSwipe';
import { useStartBrew } from '@/lib/startBrew';
import { cn } from '@/lib/utils';

const TABS = [
  { path: '/', label: 'Bar', icon: Coffee },
  { path: '/cellar', label: 'Cellar', icon: Bean },
  { path: '/insights', label: 'Insights', icon: ChartColumn },
] as const satisfies ReadonlyArray<{ path: TabPath; label: string; icon: LucideIcon }>;

/** The open tab, if a main page is open, and what the detached button does there. */
function useDockState() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const tab = tabPathOf(pathname);
  const goBack = usePageBack();
  const startBrew = useStartBrew();
  const timer = useBrewTimer();
  const unfinished = useUnfinishedBrew();
  useEffect(() => {
    if (tab) lastMainPage.set(tab);
  }, [tab]);
  return {
    pathname,
    tab,
    // The brew page has the timer itself.
    timer: isRunning(timer) && !isBrewPath(pathname) ? timer : null,
    // What Brew does: it goes on with the brew that was left unsaved.
    brewWord: unfinished ? 'Resume' : 'Brew',
    back: () => {
      haptics.selection();
      goBack();
    },
    brew: () => {
      haptics.toggle();
      startBrew();
    },
  };
}

/** The dock's row holds the tabs and a button with its word from this width, in `rem`. */
const WORDED_ROW = 17;
const WORDED_BUTTON = '7.5rem';
const ICON_BUTTON = '4rem';

/** What a running timer's button says, whichever dock it is in. */
const TIMER_LABEL = 'Back to the brew, timer running';

/**
 * Catch's floating glass tab bar with a detached button, along the bottom of a phone. Its tabs
 * are the three main pages, and its indicator follows a swipe between them; the button starts a
 * brew. In Settings the tabs become a picker for its pages, as Catch's do, and the button becomes
 * Back. On the brew page Back takes the tabs' place and the button is the page's own action, Save
 * (`lib/brewPage.ts`). A brew that was left unsaved makes Brew read Resume. While a timer runs its time takes Brew's place, which would lead to the same
 * brew, and stands beside Back in Settings. It slides away as the page scrolls down, and back as it scrolls up, but not
 * on the brew page, whose buttons stay in reach.
 */
export function Dock() {
  const { pathname, tab, timer, brewWord, back, brew } = useDockState();
  const navigate = useNavigate();
  const swipePosition = pageSwipePosition.use();
  const dockRef = useRef<HTMLDivElement>(null);
  const inSettings = isSettingsPath(pathname);
  const brewing = isBrewPath(pathname);
  const save = brewAction.use();
  const settingsPage = settingsPageFor(pathname);
  const admin = useAdminAccess();
  // The picker belongs to the page it was opened on, so it is closed on the next.
  const [pickerOn, setPickerOn] = useState<string | null>(null);
  const picking = inSettings && pickerOn === pathname;
  const [hovered, setHovered] = useState<SettingsPath | null>(null);
  const row = useRef<HTMLDivElement>(null);
  const worded = useElementWidth(row) >= remInPixels(WORDED_ROW);
  const scrollHidden = useDockScroll(pathname, !swipePosition && !picking && !brewing, dockRef);

  const closePicker = useCallback(() => {
    setPickerOn(null);
    row.current?.querySelector<HTMLElement>('[data-settings-selector]')?.focus();
  }, []);
  useBackHandler(picking, closePicker);
  useEffect(() => {
    if (!picking) return;
    const outside = (event: Event) => {
      if (!(event.target instanceof Node) || !row.current?.contains(event.target))
        setPickerOn(null);
    };
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closePicker();
    };
    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('keydown', onEscape);
    return () => {
      window.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('keydown', onEscape);
    };
  }, [picking, closePicker]);

  function selectSettingsPage(path: SettingsPath) {
    setPickerOn(null);
    setHovered(null);
    if (path === settingsPage?.path) return;
    haptics.selection();
    // Moving between pages of Settings replaces history, so Back leaves it in one step.
    void navigate({ to: path, replace: true });
  }
  // A pull that closes Settings moves the whole of it, the dock too (`Page`'s `onPull`).
  const pullY = useSettingsSwipeY();
  const dockY = useTransform(() => {
    const y = `${pullY.get()}px`;
    const progress = dockScrollProgress.get();
    return progress === 0
      ? y
      : `calc(${y} + ${progress} * (var(--dock-height) + var(--dock-bottom) + 1.5rem))`;
  });

  return (
    <motion.div
      ref={dockRef}
      data-dock=""
      data-scroll-hidden={scrollHidden}
      style={{ y: dockY }}
      className="pointer-events-none fixed inset-x-0 bottom-[var(--dock-bottom)] z-40 flex justify-center overflow-x-clip pr-[calc(var(--detail-pane,0px)+max(0.75rem,var(--page-safe-right)))] pl-[max(0.75rem,var(--safe-left))]"
    >
      <motion.div
        ref={row}
        className="pointer-events-auto relative flex w-full max-w-md items-end"
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ ...springs.smooth, bounce: 0 }}
      >
        <SettingsTabPicker
          open={picking}
          admin={admin}
          current={settingsPage}
          hovered={hovered}
          onSelect={selectSettingsPage}
          onClose={closePicker}
        />
        <div className="relative isolate min-h-[var(--dock-height)] min-w-0 flex-1 rounded-[var(--dock-radius)] border border-transparent">
          <span
            aria-hidden
            className="glass pointer-events-none absolute -inset-px rounded-[inherit]"
          />
          <AnimatePresence initial={false}>
            {brewing ? (
              <DockLayer key="back">
                <BackBar onBack={back} />
              </DockLayer>
            ) : inSettings ? (
              <SettingsTabSelector
                key="settings"
                current={settingsPage}
                open={picking}
                onOpenChange={(open) => setPickerOn(open ? pathname : null)}
                onHover={setHovered}
                onSelect={selectSettingsPage}
                pickerRoot={row}
              />
            ) : (
              <DockLayer key="tabs">
                <Tabs active={tab} swipePosition={swipePosition} />
              </DockLayer>
            )}
          </AnimatePresence>
        </div>
        <AnimatePresence initial={false}>
          {timer && inSettings && (
            <motion.div key="timer" className="shrink-0" {...grownTo('5rem')}>
              <ActionButton
                shown="timer"
                label={TIMER_LABEL}
                word={<TimerDigits timer={timer} short />}
                focusKey="dock-timer"
                onPress={brew}
              />
            </motion.div>
          )}
          {(!brewing || save) && (
            <motion.div
              key="action"
              className="shrink-0"
              {...grownTo(inSettings || !(worded || brewing) ? ICON_BUTTON : WORDED_BUTTON)}
            >
              {save && brewing ? (
                <ActionButton
                  shown="save"
                  label={save.label}
                  icon={Check}
                  word={save.label}
                  disabled={save.disabled}
                  focusKey="brew-save"
                  onPress={save.onPress}
                />
              ) : inSettings ? (
                <ActionButton shown="back" label="Back" icon={ChevronLeft} quiet onPress={back} />
              ) : timer ? (
                <ActionButton
                  shown="timer"
                  label={TIMER_LABEL}
                  icon={worded ? Timer : undefined}
                  word={<TimerDigits timer={timer} short />}
                  onPress={brew}
                />
              ) : (
                <ActionButton
                  shown="brew"
                  label={brewWord}
                  icon={brewWord === 'Resume' ? Play : Plus}
                  word={worded ? brewWord : undefined}
                  onPress={brew}
                />
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </motion.div>
  );
}

/** How a button beside the dock's bar comes and goes: the bar makes room for it. */
const grownTo = (width: string) => {
  const gone = { opacity: 0, scale: 0.4, width: 0, marginLeft: 0 };
  return {
    initial: gone,
    animate: { opacity: 1, scale: 1, width, marginLeft: '0.75rem' },
    exit: gone,
    transition: springs.smooth,
  };
};

/** What fills the dock's bar, which crossfades as a page needs something else there. */
function DockLayer({ children }: { children: ReactNode }) {
  return (
    <motion.div
      className="absolute inset-0"
      initial={{ opacity: 0, scale: 0.92 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.92, transition: { duration: 0.16 } }}
      transition={springs.smooth}
    >
      {children}
    </motion.div>
  );
}

function BackBar({ onBack }: { onBack: () => void }) {
  return (
    <div className="absolute inset-0 p-1">
      <motion.button
        type="button"
        data-focus-key="dock-action"
        onClick={onBack}
        whileTap={{ scale: 0.97 }}
        transition={springs.snappy}
        className="flex size-full items-center gap-1 rounded-[calc(var(--dock-radius)-0.25rem)] px-3 font-medium text-[length:var(--dock-label)] outline-none transition-colors hover:bg-foreground/[0.05] focus-visible:ring-2 focus-visible:ring-ring/70"
      >
        <ChevronLeft className="size-6" aria-hidden />
        Back
      </motion.button>
    </div>
  );
}

/**
 * The same dock stood on its side at the left edge, on a desktop and a phone held sideways: the
 * tabs one above another, each named under its icon, and the button below them. There is width to
 * spare and height to keep, so it stays where it is while the page scrolls. A running timer takes
 * Brew's place, and stands under Back where that is.
 */
export function SideDock() {
  const { tab, timer, brewWord, back, brew } = useDockState();
  return (
    <div
      data-side-dock=""
      data-timer={timer && tab === null ? '' : undefined}
      className="pointer-events-none fixed inset-y-0 left-[var(--side-dock-left)] z-40 flex w-[var(--side-dock-width)] flex-col justify-center pt-[var(--safe-top)] pb-[var(--safe-bottom)]"
    >
      <motion.div
        className="pointer-events-auto relative flex flex-col gap-3"
        initial={{ opacity: 0, x: -24 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ ...springs.smooth, bounce: 0 }}
      >
        <div className="relative isolate h-[calc(3*var(--side-dock-tab)+0.5rem)] rounded-[var(--dock-radius)] border border-transparent">
          <span
            aria-hidden
            className="glass pointer-events-none absolute -inset-px rounded-[inherit]"
          />
          <Tabs active={tab} swipePosition={null} vertical />
        </div>
        {tab !== null && timer ? (
          <ActionButton
            shown="timer"
            label={TIMER_LABEL}
            icon={Timer}
            word={<TimerDigits timer={timer} short />}
            vertical
            onPress={brew}
          />
        ) : tab === null ? (
          <ActionButton
            shown="back"
            label="Back"
            icon={ChevronLeft}
            word="Back"
            quiet
            vertical
            onPress={back}
          />
        ) : (
          <ActionButton
            shown="brew"
            label={brewWord}
            icon={brewWord === 'Resume' ? Play : Plus}
            word={brewWord}
            vertical
            onPress={brew}
          />
        )}
        {tab === null && timer && (
          <ActionButton
            shown="timer"
            label={TIMER_LABEL}
            word={<TimerDigits timer={timer} short />}
            focusKey="dock-timer"
            vertical
            low
            onPress={brew}
          />
        )}
      </motion.div>
    </div>
  );
}

function Tabs({
  active,
  swipePosition,
  vertical = false,
}: {
  active: TabPath | null;
  swipePosition: MotionValue<number> | null;
  vertical?: boolean;
}) {
  const openTab = useOpenTab();
  const ref = useRef<HTMLElement>(null);
  // While a finger is down the indicator follows it (scrubbing).
  const [pressed, setPressed] = useState<TabPath | null>(null);
  const shown = pressed ?? active;
  const slot = shown ? TAB_PATHS.indexOf(shown) : -1;
  const position = useMotionValue(Math.max(slot, 0));
  const indicatorOffset = useTransform(position, (value) => `${value * 100}%`);
  const reducedMotion = useReducedMotion();
  useLayoutEffect(() => {
    if (swipePosition && !reducedMotion) {
      const update = () => position.set(swipePosition.get());
      update();
      return swipePosition.on('change', update);
    }
    if (slot < 0) return;
    if (reducedMotion) {
      position.set(slot);
      return;
    }
    if (position.get() === slot) return;
    const animation = animate(position, slot, springs.snappy);
    return () => animation.stop();
  }, [slot, position, swipePosition, reducedMotion]);

  function tabAt(event: PointerEvent<HTMLElement>): TabPath | null {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return active;
    const along = vertical
      ? (event.clientY - box.top) / box.height
      : (event.clientX - box.left) / box.width;
    const index = Math.floor(along * TABS.length);
    return TABS[Math.min(TABS.length - 1, Math.max(0, index))]?.path ?? active;
  }

  function go(path: TabPath) {
    if (path !== active || openedDetail.get() !== null) haptics.selection();
    openTab(path);
  }

  function onPointerDown(event: PointerEvent<HTMLElement>) {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setPressed(tabAt(event));
  }

  function onPointerMove(event: PointerEvent<HTMLElement>) {
    if (!pressed) return;
    const next = tabAt(event);
    if (next && next !== pressed) {
      haptics.selection();
      setPressed(next);
    }
  }

  function onPointerUp() {
    if (!pressed) return;
    const target = pressed;
    setPressed(null);
    go(target);
  }

  return (
    <nav
      ref={ref}
      aria-label="Main"
      className={cn(
        'absolute inset-0 grid touch-none select-none p-1 [-webkit-touch-callout:none]',
        vertical ? 'grid-rows-3' : 'grid-cols-3',
      )}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => setPressed(null)}
      onContextMenu={(event) => event.preventDefault()}
    >
      {/* One indicator keeps its painted position when a swipe commits to a new route. */}
      <AnimatePresence initial={false}>
        {(shown !== null || swipePosition) && (
          <motion.span
            key="indicator"
            data-dock-indicator=""
            aria-hidden
            className={cn(
              'pointer-events-none absolute top-1 left-1 rounded-[calc(var(--dock-radius)-0.25rem)] bg-foreground/[0.08] shadow-[inset_0_1px_0_var(--glass-highlight)]',
              vertical
                ? 'right-1 h-[calc((100%_-_0.5rem)/3)]'
                : 'bottom-1 w-[calc((100%_-_0.5rem)/3)]',
            )}
            style={vertical ? { y: indicatorOffset } : { x: indicatorOffset }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, scale: pressed ? 1.06 : 1 }}
            exit={{ opacity: 0 }}
            transition={springs.snappy}
          />
        )}
      </AnimatePresence>
      {TABS.map((tab, index) => (
        <Link
          key={tab.path}
          to={tab.path}
          data-focus-key={`tab:${tab.path}`}
          aria-label={tab.label}
          aria-current={active === tab.path ? 'page' : undefined}
          aria-keyshortcuts={String(index + 1)}
          draggable={false}
          onDragStart={(event) => event.preventDefault()}
          // The nav handles pointer taps so scrubbing works; the keyboard and other synthesized
          // activations still work without a pointer.
          onClick={(event) => {
            event.preventDefault();
            if (event.detail === 0) go(tab.path);
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return;
            // Firefox gives Enter's native click detail=1, like a pointer click.
            event.preventDefault();
            go(tab.path);
          }}
          className="relative z-0 flex items-center justify-center rounded-[calc(var(--dock-radius)-0.25rem)] text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
        >
          <TabIcon
            icon={tab.icon}
            label={vertical ? tab.label : undefined}
            index={index}
            position={position}
            chosen={shown !== null || swipePosition !== null}
            pressed={pressed === tab.path}
          />
        </Link>
      ))}
    </nav>
  );
}

function TabIcon({
  icon: Icon,
  label,
  index,
  position,
  chosen,
  pressed,
}: {
  icon: LucideIcon;
  /** Shown under the icon where there is room for it: the dock at the side. */
  label?: string;
  index: number;
  position: MotionValue<number>;
  /** Whether a tab is chosen at all: in Settings none is. */
  chosen: boolean;
  pressed: boolean;
}) {
  const color = useTransform(() => {
    const weight = chosen ? Math.max(0, 1 - Math.abs(index - position.get())) * 100 : 0;
    return `color-mix(in oklab, var(--brand) ${weight}%, var(--muted-foreground))`;
  });
  return (
    <motion.span
      className="flex flex-col items-center gap-1"
      style={{ color }}
      animate={{ scale: pressed ? 1.12 : 1 }}
      transition={springs.snappy}
    >
      <Icon className="size-6" aria-hidden />
      {label && (
        <span aria-hidden className="font-medium text-[length:var(--side-dock-label)] leading-none">
          {label}
        </span>
      )}
    </motion.span>
  );
}

/** The detached button: Brew on the main pages, and Back or Save elsewhere. */
function ActionButton({
  shown,
  label,
  word,
  icon: Icon,
  quiet = false,
  vertical = false,
  low = false,
  disabled,
  focusKey = 'dock-action',
  onPress,
}: {
  /** What it is now: another one springs in with its icon. */
  shown: 'brew' | 'back' | 'save' | 'timer';
  label: string;
  /** Written beside the icon, or under it where the dock stands on its side. */
  word?: ReactNode;
  icon?: LucideIcon;
  /** On glass rather than the accent. */
  quiet?: boolean;
  vertical?: boolean;
  /** Only as tall as its word needs. */
  low?: boolean;
  disabled?: boolean;
  /** Finds the button that does the same in the other dock, or on the page (`lib/keepFocus.ts`). */
  focusKey?: string;
  onPress: () => void;
}) {
  return (
    <motion.button
      type="button"
      aria-label={label}
      aria-keyshortcuts={shown === 'brew' ? 'b' : undefined}
      data-focus-key={focusKey}
      disabled={disabled}
      onClick={onPress}
      whileTap={{ scale: 0.88 }}
      transition={springs.snappy}
      className={cn(
        'relative flex items-center justify-center rounded-[var(--dock-radius)] outline-none focus-visible:ring-2 focus-visible:ring-ring/70 focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none',
        low
          ? 'h-[var(--side-dock-timer)] w-full'
          : vertical
            ? 'size-[var(--side-dock-width)]'
            : 'h-[var(--dock-height)] w-full',
      )}
    >
      <span
        aria-hidden
        className={cn('glass absolute inset-0 rounded-[var(--dock-radius)]', !quiet && 'opacity-0')}
      />
      <motion.span
        aria-hidden
        className="absolute inset-0 rounded-[var(--dock-radius)] bg-brand shadow-[0_8px_24px_-6px_var(--glass-shadow),inset_0_1px_0_rgb(255_255_255/0.25)]"
        initial={false}
        animate={{ opacity: quiet ? 0 : disabled ? 0.5 : 1 }}
        transition={springs.smooth}
      />
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span
          key={shown}
          className={cn(
            'relative flex items-center whitespace-nowrap font-semibold',
            vertical ? 'flex-col gap-1' : 'gap-1.5',
            quiet ? 'text-foreground' : 'text-brand-foreground',
          )}
          initial={{ scale: 0.4, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          exit={{ scale: 0.4, opacity: 0 }}
          transition={springs.bouncy}
        >
          {Icon && <Icon className="size-6" strokeWidth={2.25} aria-hidden />}
          {word && (
            <span
              aria-hidden
              className={cn(
                shown === 'timer' && 'tabular-nums',
                !vertical
                  ? 'text-[length:var(--dock-label)]'
                  : shown === 'timer'
                    ? 'text-[length:var(--side-dock-time)] leading-none'
                    : 'text-[length:var(--side-dock-label)] leading-none',
              )}
            >
              {word}
            </span>
          )}
        </motion.span>
      </AnimatePresence>
    </motion.button>
  );
}
