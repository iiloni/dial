import { useWindowVirtualizer, type VirtualItem, windowScroll } from '@tanstack/react-virtual';
import { memo, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { BrewRow } from '@/components/BrewRow/BrewRow';
import { SectionCard } from '@/components/SectionCard/SectionCard';
import { SlidingList } from '@/components/SlidingList/SlidingList';
import { timeText } from '@/lib/caffeineText';
import { useHour12 } from '@/lib/clock';
import { openedDetail } from '@/lib/detailView';
import { dayText } from '@/lib/historyText';
import type { BrewDay } from '@/lib/historyView';
import { usePageSurface } from '@/lib/pageSurface';
import { remInPixels, textZoom } from '@/lib/rem';

/** What a day takes until it has been drawn: its heading and the space under it, and each row. */
const HEADING_REM = 3.25;
const ROW_REM = 5.75;
/** How long the list keeps one width before a fold, or the pane beside it, is taken to be done. */
const RESTED_MS = 200;

/**
 * The heights of the days that were drawn, for the next time the page is: it comes back scrolled to
 * where it was left, which has to be the same brew. They hold at one width and one font size alone.
 */
let kept: { page: string; days: VirtualItem[] } = { page: '', days: [] };
const pageNow = () => [window.innerWidth, remInPixels(1), textZoom()].join(' ');

/**
 * Brews under their days, of which only those near the screen are in the page: a list of years stays
 * as quick as one of a week. The window scrolls it, with the rest of the page.
 */
export const HistoryList = memo(function HistoryList({
  days,
  zone,
  today,
  currencies,
}: {
  days: readonly BrewDay[];
  zone: string;
  today: string;
  /** Of each bag's price, by the bag's id. */
  currencies: ReadonlyMap<string, string>;
}) {
  const list = useRef<HTMLOListElement>(null);
  const surface = usePageSurface();
  const opened = openedDetail.use();
  const openId = opened?.kind === 'brew' ? opened.id : null;
  /** How far down the page the list starts. */
  const [top, setTop] = useState(0);
  // While the pager moves, the window's scroll can be another page's: only the active one sets it.
  const isActive = surface?.active ?? true;
  const scrolls = useRef(isActive);
  useLayoutEffect(() => {
    scrolls.current = isActive;
  }, [isActive]);

  const virtualizer = useWindowVirtualizer({
    count: days.length,
    getItemKey: (index) => days[index]?.date ?? index,
    estimateSize: (index) =>
      remInPixels(HEADING_REM + ROW_REM * (days[index]?.brews.length ?? 1)) * textZoom(),
    overscan: 3,
    scrollMargin: top,
    initialMeasurementsCache: kept.page === pageNow() ? kept.days : [],
    scrollToFn: (offset, options, instance) => {
      if (scrolls.current) windowScroll(offset, options, instance);
    },
    // The pager draws the page while another one still holds the window's scroll.
    initialOffset: () => surface?.scrollY.get() ?? window.scrollY,
    observeElementOffset: (_, report) => {
      const scrollY = surface?.scrollY;
      if (scrollY) {
        report(scrollY.get(), false);
        return scrollY.on('change', (y) => report(y, false));
      }
      const follow = () => report(window.scrollY, false);
      follow();
      window.addEventListener('scroll', follow, { passive: true });
      return () => window.removeEventListener('scroll', follow);
    },
  });

  useLayoutEffect(() => {
    const element = list.current;
    if (!element) return;
    const page = element.closest('[data-page-content]');
    const above = page ? page.getBoundingClientRect().top : -window.scrollY;
    setTop(Math.round(element.getBoundingClientRect().top - above));
  });

  // The days are measured as soon as their brews change, and not only once the browser says so: the
  // ones below would be drawn at their old places first, and could not slide from there.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `days` is what changes them.
  useLayoutEffect(() => {
    // Not in the effect itself: React refuses to render at once there.
    queueMicrotask(() => {
      const heights = [...(list.current?.children ?? [])].map(
        (day) => [virtualizer.indexFromElement(day), (day as HTMLElement).offsetHeight] as const,
      );
      // React would put the new places off until after `SlidingList` has looked for them.
      flushSync(() => {
        for (const [index, height] of heights) virtualizer.resizeItem(index, height);
      });
    });
  }, [virtualizer, days]);

  const openIndex = openId
    ? days.findIndex(({ brews }) => brews.some(({ id }) => id === openId))
    : -1;
  const followed = useRef(openIndex);
  useLayoutEffect(() => {
    followed.current = openIndex;
  }, [openIndex]);

  // Another width breaks the lines elsewhere, so every height is another one. The day at the top of
  // the screen stays where it is, through a fold or as a brew opens beside the list, unless the day
  // of the open brew is in sight. It is picked once: the pane changes the width in many small steps.
  useLayoutEffect(() => {
    const element = list.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    let width = element.clientWidth;
    let held: { index: number; into: number } | null = null;
    let frame = 0;
    let rest = 0;
    const pick = () => {
      const y = window.scrollY;
      // At the top of the page there is more above the list to keep in sight.
      if (y <= virtualizer.options.scrollMargin) return null;
      const open = virtualizer.measurementsCache[followed.current];
      const isInSight = open && open.start >= y && open.start < y + window.innerHeight;
      const day = isInSight ? open : virtualizer.getVirtualItemForOffset(y);
      return day ? { index: day.index, into: y - day.start } : null;
    };
    const settle = () => {
      const day = held && scrolls.current && virtualizer.measurementsCache[held.index];
      if (held && day) window.scrollTo({ top: day.start + held.into, behavior: 'instant' });
    };
    const observer = new ResizeObserver(() => {
      if (element.clientWidth === width) return;
      width = element.clientWidth;
      if (scrolls.current) held ??= pick();
      virtualizer.measure();
      for (const day of element.children)
        virtualizer.resizeItem(
          virtualizer.indexFromElement(day),
          (day as HTMLElement).offsetHeight,
        );
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(settle);
      window.clearTimeout(rest);
      rest = window.setTimeout(() => {
        settle();
        held = null;
      }, RESTED_MS);
    });
    observer.observe(element);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(rest);
      observer.disconnect();
    };
  }, [virtualizer]);

  useLayoutEffect(
    () => () => {
      kept = { page: pageNow(), days: virtualizer.measurementsCache };
    },
    [virtualizer],
  );

  const items = virtualizer.getVirtualItems();
  return (
    <SlidingList of={days}>
      <ol
        ref={list}
        aria-label="Brews by day"
        className="relative [overflow-anchor:none]"
        style={{ height: virtualizer.getTotalSize() }}
      >
        {items.map(({ index, key, start }) => {
          const day = days[index];
          return (
            day && (
              <li
                key={key}
                ref={virtualizer.measureElement}
                data-index={index}
                data-slide={day.date}
                aria-setsize={days.length}
                aria-posinset={index + 1}
                className="absolute inset-x-0 top-0 pb-5"
                style={{ transform: `translateY(${start - top}px)` }}
              >
                <Day
                  day={day}
                  zone={zone}
                  today={today}
                  currencies={currencies}
                  openId={index === openIndex ? openId : null}
                />
              </li>
            )
          );
        })}
      </ol>
    </SlidingList>
  );
});

const Day = memo(function Day({
  day: { date, brews },
  zone,
  today,
  currencies,
  openId,
}: {
  day: BrewDay;
  zone: string;
  today: string;
  currencies: ReadonlyMap<string, string>;
  openId: string | null;
}) {
  useHour12();
  return (
    <SectionCard flush title={dayText(date, today)}>
      {brews.map((brew) => (
        <div key={brew.id} data-slide={brew.id}>
          <BrewRow
            brew={brew}
            when={timeText(brew.brewedAt, zone)}
            currency={currencies.get(brew.bagId)}
            isOpen={brew.id === openId}
          />
        </div>
      ))}
    </SectionCard>
  );
});
