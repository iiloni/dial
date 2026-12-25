import { useWindowVirtualizer, type VirtualItem } from '@tanstack/react-virtual';
import { memo, useLayoutEffect, useRef, useState } from 'react';
import { BrewRow } from '@/components/BrewRow/BrewRow';
import { SectionCard } from '@/components/SectionCard/SectionCard';
import { openedDetail } from '@/lib/detailView';
import { clockText, dayText } from '@/lib/historyText';
import type { BrewDay } from '@/lib/historyView';
import { usePageSurface } from '@/lib/pageSurface';
import { remInPixels } from '@/lib/rem';

/** What a day takes until it has been drawn: its heading and the space under it, and each row. */
const HEADING_REM = 3.25;
const ROW_REM = 5.75;

/**
 * The heights of the days that were drawn, for the next time the page is: it comes back scrolled to
 * where it was left, which has to be the same brew. They hold at one width of the list alone.
 */
let kept: { width: number; days: VirtualItem[] } = { width: 0, days: [] };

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

  const virtualizer = useWindowVirtualizer({
    count: days.length,
    getItemKey: (index) => days[index]?.date ?? index,
    estimateSize: (index) => remInPixels(HEADING_REM + ROW_REM * (days[index]?.brews.length ?? 1)),
    overscan: 3,
    scrollMargin: top,
    initialMeasurementsCache: kept.width === window.innerWidth ? kept.days : [],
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

  const openIndex = openId
    ? days.findIndex(({ brews }) => brews.some(({ id }) => id === openId))
    : -1;
  const followed = useRef(openIndex);
  useLayoutEffect(() => {
    followed.current = openIndex;
  }, [openIndex]);

  // Another width breaks the lines elsewhere, so every height is another one. The day at the top of
  // the screen stays where it is, through a fold or as a brew opens beside the list, unless the day
  // of the open brew is in sight.
  useLayoutEffect(() => {
    const element = list.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    let width = element.clientWidth;
    let frame = 0;
    const observer = new ResizeObserver(() => {
      if (element.clientWidth === width) return;
      width = element.clientWidth;
      const y = virtualizer.scrollOffset ?? 0;
      const open = virtualizer.measurementsCache[followed.current];
      const isInSight = open && open.start >= y && open.start < y + window.innerHeight;
      const day = isInSight ? open : virtualizer.getVirtualItemForOffset(y);
      virtualizer.measure();
      // At the top of the page there is more above the list to keep in sight.
      if (!day || y <= virtualizer.options.scrollMargin) return;
      const settle = () => {
        const now = virtualizer.measurementsCache[day.index];
        if (now) window.scrollTo({ top: now.start + y - day.start, behavior: 'instant' });
      };
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        settle();
        // Once more when the days in sight have been measured.
        frame = requestAnimationFrame(settle);
      });
    });
    observer.observe(element);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [virtualizer]);

  useLayoutEffect(
    () => () => {
      kept = { width: window.innerWidth, days: virtualizer.measurementsCache };
    },
    [virtualizer],
  );

  const items = virtualizer.getVirtualItems();
  return (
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
  return (
    <SectionCard flush title={dayText(date, today)}>
      {brews.map((brew) => (
        <BrewRow
          key={brew.id}
          brew={brew}
          when={clockText(brew.brewedAt, zone)}
          currency={currencies.get(brew.bagId)}
          isOpen={brew.id === openId}
        />
      ))}
    </SectionCard>
  );
});
