import type { BurrZeroEvent, Grinder } from '@dial/shared';
import {
  type KeyboardEvent,
  memo,
  type PointerEvent,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { CHART_TEXT, ChartFrame, ChartTable, XAxis, YAxis } from '@/components/Chart/Chart';
import { TasteMark, tasteGlyph } from '@/components/TasteMark/TasteMark';
import { daysText, instantText } from '@/lib/cellarText';
import {
  baselineText,
  type Dates,
  eventLines,
  eventText,
  markLines,
  markRecipe,
  readingText,
  tasteText,
} from '@/lib/driftText';
import type { DriftView, Mark } from '@/lib/driftView';
import { pageMeasure, useLayoutMode } from '@/lib/layout';
import { OWN_ESCAPE } from '@/lib/ownEscape';
import { chartLayout } from './chartLayout';
import { placedMarks, REACH, type Reading, readingsNear, readingsOf } from './readings';

type DriftChartProps = {
  view: DriftView;
  grinder: Grinder;
  /** The grinder's burr swaps, the first one first. */
  swaps: readonly BurrZeroEvent[];
  /** Each bag's name, by its id. */
  bagNames: ReadonlyMap<string, string>;
  /** What the chart shows, in a sentence. */
  label: string;
  dates: Dates;
};

/**
 * Every brew at its age and grind, with finer at the top (docs/spec.md, "Drift"). A mark is read
 * under the mouse, by a tap near it or with the arrow keys, and all are in the table.
 */
export function DriftChart({ view, grinder, swaps, bagNames, label, dates }: DriftChartProps) {
  const { short, side, split } = useLayoutMode();
  const { rem, zoom } = pageMeasure.use();
  /** One `rem` of text: a phone's larger font enlarges that alone. */
  const text = rem * zoom;
  // Larger labels do not take their room from the marks.
  const height = rem * (short ? (split ? 16 : 12) : side ? 23 : 17) + (text - rem) * 4;
  const nameOf = (id: string) => bagNames.get(id) ?? '';
  const madeWith = ({ bag, baseline }: Mark) => ({
    bag: nameOf(bag.id),
    burrs: view.baseline === 'all' ? baselineText(baseline, swaps, dates) : undefined,
  });
  /** What a reading says: a line to stand out, and the rest. */
  const wordsOf = ({ mark, event }: Reading) =>
    mark
      ? {
          title: `${readingText(mark)} · ${tasteText(mark)}`,
          lines: markLines(mark, madeWith(mark), dates),
        }
      : { title: eventText(event.event), lines: eventLines(event, nameOf(event.bag.id), dates) };
  return (
    <ChartFrame
      label={label}
      height={height}
      table={
        <>
          <ChartTable
            caption="Brews on show, by age"
            headings={['Age', 'Grind', 'Taste', 'Recipe', 'Brewed', 'Bag']}
            rows={[...view.marks]
              .sort((a, b) => a.age - b.age)
              .map((mark) => ({
                key: mark.key,
                name: daysText(mark.age),
                cells: [
                  readingText(mark),
                  tasteText(mark),
                  markRecipe(mark),
                  instantText(mark.brew.brewedAt, dates.zone, dates.today),
                  markLines(mark, madeWith(mark), dates).at(-1),
                ],
              }))}
          />
          {view.events.length > 0 && (
            <ChartTable
              caption="Changes to the grinder"
              headings={['Age', 'Change', 'Date', 'Bag']}
              rows={view.events.map(({ key, event, bag, age }) => ({
                key,
                name: daysText(age),
                cells: [
                  eventText(event),
                  instantText(event.occurredAt, dates.zone, dates.today),
                  nameOf(bag.id),
                ],
              }))}
            />
          )}
        </>
      }
      overlay={(width) => (
        <Readout view={view} grinder={grinder} size={{ width, height, text }} wordsOf={wordsOf} />
      )}
    >
      {(width) => (
        <Drawing
          view={view}
          grinder={grinder}
          swaps={swaps}
          zone={dates.zone}
          today={dates.today}
          width={width}
          height={height}
          text={text}
        />
      )}
    </ChartFrame>
  );
}

/** A year of brews is a lot to draw, so reading one of them leaves the drawing alone. */
const Drawing = memo(function Drawing({
  view,
  grinder,
  swaps,
  zone,
  today,
  width,
  height,
  text,
}: {
  view: DriftView;
  grinder: Grinder;
  swaps: readonly BurrZeroEvent[];
  zone: string;
  today: string;
  width: number;
  height: number;
  text: number;
}) {
  const layout = chartLayout(view, grinder, { width, height, text });
  const { plot, x, y, xTicks, yTicks } = layout;
  const { bagId, lines, events } = view;
  const named = lines.filter(
    (line, index) => lines.findIndex(({ baseline }) => baseline === line.baseline) === index,
  );
  const isDimmed = (id: string) => bagId !== null && id !== bagId;
  // The bag that stands out is drawn over the others, and the newest brews over older ones.
  const marks = placedMarks(view.marks, layout).reverse();
  const inFront = bagId ? marks.filter(({ mark }) => mark.bag.id === bagId) : marks;
  const behind = bagId ? marks.filter(({ mark }) => mark.bag.id !== bagId) : [];
  const size = marks.length > 150 ? 0.62 : 0.8;
  return (
    <>
      <YAxis plot={plot} ticks={yTicks} />
      <XAxis plot={plot} ticks={xTicks} />
      <text x={0} y={text * 0.7} className={`${CHART_TEXT} font-medium`}>
        ↑ Finer
      </text>
      <text x={0} y={height - 3} className={`${CHART_TEXT} font-medium`}>
        ↓ Coarser
      </text>
      <text x={plot.right} y={height - 3} textAnchor="end" className={CHART_TEXT}>
        Days since roast
      </text>
      {events.map(({ key, event, bag, age }) => (
        <g
          key={key}
          data-event={event.eventType}
          transform={`translate(${x(age).toFixed(1)} ${plot.top.toFixed(1)})`}
          opacity={isDimmed(bag.id) ? 0.25 : undefined}
          className="text-muted-foreground"
        >
          <EventGlyph type={event.eventType} height={plot.bottom - plot.top} />
        </g>
      ))}
      <Marks marks={behind} size={size} opacity={0.2} />
      {/* Under the marks it was drawn through, but over those that do not count. */}
      <g fill="none" strokeWidth={2} strokeLinecap="round" className="stroke-brand">
        {lines.map(({ baseline, slowFed, from, to }) => (
          <line
            key={`${baseline} ${slowFed}`}
            data-part="trend"
            x1={x(from.age)}
            y1={y(from.grind)}
            x2={x(to.age)}
            y2={y(to.grind)}
            strokeDasharray={slowFed ? SLOW_DASH : undefined}
          />
        ))}
      </g>
      <Marks marks={inFront} size={size} />
      {/* Whose burrs, once each. The legend has what the dashes of the slow-fed ones mean. */}
      {named.length > 1 &&
        named.map(({ baseline, to }) => (
          <text
            key={baseline}
            x={Math.max(x(to.age), plot.left + text * 8)}
            y={Math.max(y(to.grind) - text * 0.6, plot.top + text * 0.7)}
            textAnchor="end"
            strokeWidth={4}
            paintOrder="stroke"
            className="fill-foreground stroke-card font-medium text-[0.6875rem]"
          >
            {baselineText(baseline, swaps, { zone, today })}
          </text>
        ))}
    </>
  );
});

/** Of the line for slow-fed brews. The events' dashes are longer, and upright. */
export const SLOW_DASH = '1 5';

/** A dashed line with a cap for new burrs, and a pin for a zero point, from the top of the plot. */
export function EventGlyph({ type, height }: { type: BurrZeroEvent['eventType']; height: number }) {
  if (type === 'swap_burrs')
    return (
      <g stroke="currentColor" strokeWidth={1.5}>
        <line y1={-7} y2={height} strokeDasharray="6 4" />
        <line x1={-5} x2={5} y1={-7} y2={-7} strokeLinecap="round" />
      </g>
    );
  return (
    <>
      <line y2={height} stroke="currentColor" strokeWidth={1} opacity={0.4} />
      <path d="M0 0C-2.5-3.5-5-5.5-5-9A5 5 0 0 1 5-9C5-5.5 2.5-3.5 0 0Z" fill="currentColor" />
      <circle cy={-9} r={1.8} className="fill-card" />
    </>
  );
}

function Marks({
  marks,
  size,
  opacity,
}: {
  marks: ReturnType<typeof placedMarks>;
  size: number;
  opacity?: number;
}) {
  if (marks.length === 0) return null;
  return (
    <g opacity={opacity}>
      {marks.map(({ mark: { key, brew }, x, y }) => {
        const { shape, paint, color, isOutline } = tasteGlyph(brew.tasteBucket, brew.groundFrozen);
        return (
          <g
            key={key}
            data-mark={brew.tasteBucket ?? 'none'}
            data-frozen={brew.groundFrozen || undefined}
            transform={`translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${size}) translate(-8 -8)`}
          >
            {/* An edge of the card's color keeps marks apart where they overlap. */}
            <g
              className="fill-card stroke-card"
              strokeWidth={isOutline ? 5 : 3}
              strokeLinejoin="round"
            >
              {shape}
            </g>
            <g {...paint} className={color}>
              {shape}
            </g>
          </g>
        );
      })}
    </g>
  );
}

type Picked = {
  key: string;
  /** What else is there, in the order that taps go through it. */
  stack: readonly string[];
  /** Where it was tapped. */
  at: { x: number; y: number } | null;
};

/** What the header and a dock along the bottom cover of the page, at most. */
const COVERED = { top: 64, bottom: 96 };

/**
 * What the picked mark says, next to it. A mouse reads the mark it is near. A tap picks the nearest
 * one, and another in the same place the next, so that marks on top of each other can all be read.
 * The arrow keys go through them by age.
 */
function Readout({
  view,
  grinder,
  size: { width, height, text },
  wordsOf,
}: {
  view: DriftView;
  grinder: Grinder;
  size: { width: number; height: number; text: number };
  wordsOf: (reading: Reading) => { title: string; lines: string[] };
}) {
  const [picked, setPicked] = useState<Picked | null>(null);
  const area = useRef<HTMLDivElement>(null);
  const slider = useRef<HTMLDivElement>(null);
  const byTouch = useRef(false);
  const layout = useMemo(
    () => chartLayout(view, grinder, { width, height, text }),
    [view, grinder, width, height, text],
  );
  const readings = useMemo(() => readingsOf(view, layout), [view, layout]);
  const index = readings.findIndex(({ key }) => key === picked?.key);
  const reading = readings[index];
  const isOpen = reading !== undefined;
  const { side } = useLayoutMode();
  const [isAbove, setAbove] = useState(false);
  // On the side of the mark with more of the page in sight, which a page 368 px high needs.
  useLayoutEffect(() => {
    const top = area.current?.getBoundingClientRect().top;
    if (reading === undefined || top === undefined) return;
    const over = top + reading.y - COVERED.top;
    const under = window.innerHeight - top - reading.y - (side ? 0 : COVERED.bottom);
    setAbove(over > under);
  }, [reading, side]);

  useEffect(() => {
    if (!isOpen) return;
    const leave = ({ target }: Event) => {
      if (!(target instanceof Node && area.current?.contains(target))) setPicked(null);
    };
    document.addEventListener('pointerdown', leave);
    return () => document.removeEventListener('pointerdown', leave);
  }, [isOpen]);

  const pointIn = ({ clientX, clientY, currentTarget }: React.MouseEvent) => {
    const box = currentTarget.getBoundingClientRect();
    return { x: clientX - box.left, y: clientY - box.top };
  };
  const pickAt = (event: React.MouseEvent, reach: number, isTap: boolean) => {
    const at = pointIn(event);
    // The same place, for a hand that is not quite still.
    const isAgain = picked?.at && Math.hypot(picked.at.x - at.x, picked.at.y - at.y) <= reach / 2;
    if (isTap && picked && isAgain && picked.stack.length > 1) {
      const next = picked.stack[(picked.stack.indexOf(picked.key) + 1) % picked.stack.length];
      if (next) setPicked({ ...picked, key: next });
      return;
    }
    if (isAgain) return;
    const stack = readingsNear(readings, at, reach).map(({ key }) => key);
    const [key] = stack;
    setPicked(key ? { key, stack, at: isTap ? at : null } : null);
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== 'touch') pickAt(event, REACH.mouse, false);
  };
  const go = (to: number) => {
    const { key } = readings[Math.min(readings.length - 1, Math.max(0, to))] ?? {};
    if (key) setPicked({ key, stack: [], at: null });
  };
  const onKeyDown = (event: KeyboardEvent) => {
    // Those are the browser's, such as Alt and an arrow for Back.
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Escape' && isOpen) {
      event.stopPropagation();
      setPicked(null);
      return;
    }
    const to = {
      ArrowRight: index + 1,
      ArrowUp: index + 1,
      ArrowLeft: index - 1,
      ArrowDown: index - 1,
      PageUp: index + 10,
      PageDown: index - 10,
      Home: 0,
      End: readings.length - 1,
    }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    go(to);
  };

  const place = picked ? picked.stack.indexOf(picked.key) + 1 : 0;
  const words = reading && wordsOf(reading);
  return (
    <div ref={area} className="absolute inset-0">
      <div
        ref={slider}
        role="slider"
        tabIndex={0}
        aria-label="Brews by age"
        aria-valuemin={1}
        aria-valuemax={readings.length}
        aria-valuenow={Math.max(0, index) + 1}
        aria-valuetext={
          words ? [words.title, ...words.lines].join(', ') : 'Use the arrow keys to read each brew'
        }
        {...(isOpen && { [OWN_ESCAPE]: '' })}
        onKeyDown={onKeyDown}
        onFocus={({ currentTarget }) => {
          if (!isOpen && currentTarget.matches(':focus-visible')) go(0);
        }}
        onBlur={() => setPicked(null)}
        // Beside what takes the pointer, not around it: a swipe between pages may start on a chart,
        // but not on a slider.
        className="pointer-events-none absolute -inset-1.5 rounded-xl outline-none focus-visible:ring-[3px] focus-visible:ring-ring/60"
      />
      <div
        aria-hidden
        data-part="readout"
        className="absolute inset-0"
        onPointerDown={({ pointerType }) => {
          byTouch.current = pointerType === 'touch';
        }}
        // Taking the focus from the slider would end the reading before the click came.
        onMouseDown={(event) => event.preventDefault()}
        onPointerMove={onPointerMove}
        onPointerLeave={({ pointerType }) => {
          if (pointerType !== 'touch') setPicked(null);
        }}
        onClick={(event) => {
          // The arrow keys go on from here.
          slider.current?.focus({ preventScroll: true });
          pickAt(event, byTouch.current ? REACH.touch : REACH.mouse, true);
        }}
      >
        {reading && words && (
          <>
            <span
              className="-translate-1/2 absolute size-5 rounded-full border-2 border-foreground"
              style={{ left: reading.x, top: reading.y }}
            />
            <div
              data-part="reading"
              className="glass-thick pointer-events-none absolute z-10 w-max max-w-[min(17rem,100%)] rounded-xl px-3 py-2 text-sm tabular-nums"
              // From its left end to its right one as the mark moves across, so it never leaves.
              style={{
                left: reading.x,
                translate: `${(-reading.x / width) * 100}% ${isAbove ? '-100%' : '0'}`,
                top: reading.y + (isAbove ? -16 : 16),
              }}
            >
              <p className="flex items-center gap-1.5 font-semibold">
                {reading.mark && (
                  <TasteMark
                    decorative
                    taste={reading.mark.brew.tasteBucket}
                    frozen={reading.mark.brew.groundFrozen}
                    className="size-3.5"
                  />
                )}
                {words.title}
              </p>
              {words.lines.map((line) => (
                <p key={line} className="wrap-anywhere text-foreground/80">
                  {line}
                </p>
              ))}
              {picked && picked.stack.length > 1 && (
                <p className="mt-1 text-foreground/70 text-xs">
                  {picked.at
                    ? `${place} of ${picked.stack.length} here · ${byTouch.current ? 'tap' : 'click'} again for the next`
                    : `${picked.stack.length} here · click to go through them`}
                </p>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
