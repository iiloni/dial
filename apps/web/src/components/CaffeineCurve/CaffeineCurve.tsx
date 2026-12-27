import type { ActiveCaffeine, CaffeineCurve as Curve } from '@dial/shared/engine/caffeine';
import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from 'react';
import {
  axisGap,
  CHART_TEXT,
  ChartFrame,
  ChartTable,
  type Plot,
  XAxis,
  YAxis,
} from '@/components/Chart/Chart';
import { bedtimeText, dayTimeText, hourText, mgText } from '@/lib/caffeineText';
import { hourRows, hourTicks, nearestPoint } from '@/lib/caffeineView';
import { linearScale, linePath, niceTicks } from '@/lib/chartScale';
import { useHour12 } from '@/lib/clock';
import { pageMeasure, useLayoutMode } from '@/lib/layout';
import { useElementWidth } from '@/lib/media';
import { OWN_ESCAPE } from '@/lib/ownEscape';

const ROW_NAMES = { hour: '', now: 'Now, ', bedtime: 'Bedtime, ' };
const number = new Intl.NumberFormat();

/**
 * Active caffeine through the day (docs/spec.md, "Caffeine"), in the brand's color: a line up to
 * now and dashed from there, over marks for now, bedtime and the cutoff. A pointer, a tap or the
 * arrow keys read any other time.
 */
export function CaffeineCurve({
  curve,
  cutoffMg,
  isOver,
  zone,
  today,
}: {
  curve: Curve;
  cutoffMg: number;
  /** Whether more than the cutoff will be left at bedtime. */
  isOver: boolean;
  zone: string;
  /** In the bar's zone. */
  today: string;
}) {
  const { short } = useLayoutMode();
  useHour12();
  const [picked, setPicked] = useState<number | null>(null);
  const { points, now, bedtime } = curve;
  const start = points[0]?.at ?? now.at;
  const end = points.at(-1)?.at ?? now.at;
  const { rem, zoom } = pageMeasure.use();
  /** One `rem` of text: a phone's larger font enlarges that alone. */
  const text = rem * zoom;
  const line = text * 0.95;
  // Larger labels do not take their room from the curve.
  const height = rem * (short ? 9 : 12) + (text - rem) * 3;
  const values = niceTicks(0, Math.max(cutoffMg, ...points.map(({ mg }) => mg)), short ? 2 : 3);
  const labels = values.map((mg) => number.format(mg));
  // A character of the axis is a bit over half as wide as it is tall.
  const charWidth = text * 0.6875 * 0.58;
  const plotIn = (width: number): Plot => ({
    left: Math.max(...labels.map(({ length }) => length)) * charWidth + 8,
    right: width - 1,
    // Two rows, for when now is close to bedtime.
    top: line * 2 + 4,
    bottom: height - line - axisGap(text),
  });
  const scales = (width: number) => {
    const plot = plotIn(width);
    return {
      plot,
      x: linearScale([start, end], [plot.left, plot.right]),
      y: linearScale([0, values.at(-1) ?? 1], [plot.bottom, plot.top]),
    };
  };
  const rows = hourRows(curve);
  // As drawn: whether the two fit side by side is too close to call from a guess.
  const nowName = useRef<SVGTextElement>(null);
  const bedtimeName = useRef<SVGTextElement>(null);
  const nowWidth = useElementWidth(nowName);
  const bedtimeWidth = useElementWidth(bedtimeName);
  /** Between those two, and from "Now" to the line for bedtime. */
  const gap = text * 0.375;

  return (
    <ChartFrame
      label={`Active caffeine today: ${mgText(now.mg)} now, ${mgText(bedtime.mg)} at bedtime, ${bedtimeText(bedtime.at, zone, today)}`}
      height={height}
      table={
        <ChartTable
          caption="Active caffeine by the hour"
          headings={['Time', 'Active']}
          rows={rows.map(({ at, mg, is }) => ({
            key: `${is} ${at}`,
            name: `${ROW_NAMES[is]}${dayTimeText(at, zone, today)}`,
            cells: [mgText(mg)],
          }))}
        />
      }
      overlay={(width) => (
        <Readout
          at={picked}
          onPick={setPicked}
          curve={curve}
          scales={scales(width)}
          span={[start, end]}
          wordsOf={(point) => [mgText(point.mg), dayTimeText(point.at, zone, today)]}
        />
      )}
    >
      {(width) => {
        const { plot, x, y } = scales(width);
        const drawn = points.map(({ at, mg }) => ({ x: x(at), y: y(mg) }));
        const upTo = points.findLastIndex(({ at }) => at <= now.at);
        const past = drawn.slice(0, upTo + 1);
        const nowX = x(now.at);
        const bedtimeX = x(bedtime.at);
        const cutoffY = y(cutoffMg);
        const hours = hourTicks(start, end, zone, (plot.right - plot.left) / (charWidth * 8));
        const nowLabel = place('Now', nowX, plot, charWidth, nowWidth);
        const bedtimeLabel = place('Bedtime', bedtimeX, plot, charWidth, bedtimeWidth);
        const cutoffText = `Cutoff ${mgText(cutoffMg)}`;
        const cutoffWidth = cutoffText.length * charWidth;
        // Over its line, or under it where only that is clear or there is no room over it.
        const places = [cutoffY - 5, cutoffY + line]
          .filter((base) => base - line >= plot.top && base <= plot.bottom)
          .map((base) => ({
            base,
            from: clearPlace(
              plot,
              cutoffWidth,
              (from, to) =>
                [nowX, bedtimeX].every((mark) => mark < from || mark > to) &&
                !passes(drawn, { from, to, top: base - line, bottom: base + 4 }),
            ),
          }));
        const cutoffPlace = places.find(({ from }) => from !== null) ?? places[0];
        const cutoffX = cutoffPlace?.from ?? plot.left + 4;
        const cutoffBase = cutoffPlace?.base ?? cutoffY - 5;
        const isCrowded =
          nowLabel.from < bedtimeLabel.to + gap && bedtimeLabel.from < nowLabel.to + gap;
        return (
          <>
            <YAxis
              plot={plot}
              ticks={values.map((mg, index) => ({ at: y(mg), label: labels[index] ?? '' }))}
            />
            <XAxis
              plot={plot}
              ticks={hours.map((at) => ({ at: x(at), label: hourText(at, zone) }))}
            />
            <path
              data-part="past"
              d={`${linePath(past)}V${plot.bottom}H${plot.left}Z`}
              className="fill-brand/10"
            />
            <line
              data-part="cutoff"
              x1={plot.left}
              x2={plot.right}
              y1={cutoffY}
              y2={cutoffY}
              strokeWidth={1.5}
              strokeDasharray="6 4"
              className="stroke-muted-foreground"
            />
            <line
              data-part="bedtime"
              x1={bedtimeX}
              x2={bedtimeX}
              y1={line + 2}
              y2={plot.bottom}
              strokeWidth={1.5}
              strokeDasharray="6 4"
              className="stroke-muted-foreground"
            />
            <line
              data-part="now"
              x1={nowX}
              x2={nowX}
              y1={line * (isCrowded ? 2 : 1) + 2}
              y2={plot.bottom}
              strokeWidth={1.5}
              className="stroke-foreground/60"
            />
            <g fill="none" strokeWidth={2} strokeLinejoin="round" className="stroke-brand">
              <path d={linePath(past)} strokeLinecap="round" />
              <path data-part="ahead" d={linePath(drawn.slice(upTo))} strokeDasharray="4 4" />
            </g>
            <text
              x={cutoffX}
              y={cutoffBase}
              strokeWidth={4}
              paintOrder="stroke"
              className={`${CHART_TEXT} stroke-card font-medium`}
            >
              {cutoffText}
            </text>
            <text
              ref={nowName}
              // Beside the line for bedtime, which comes down past it.
              x={
                isCrowded
                  ? Math.min(nowLabel.from, bedtimeX - gap - (nowLabel.to - nowLabel.from))
                  : nowLabel.from
              }
              y={line * (isCrowded ? 1.8 : 0.8)}
              className="fill-foreground font-medium chart-label"
            >
              Now
            </text>
            <text
              ref={bedtimeName}
              x={bedtimeLabel.from}
              y={line * 0.8}
              className={`${CHART_TEXT} font-medium`}
            >
              Bedtime
            </text>
            <Dot
              x={bedtimeX}
              y={y(bedtime.mg)}
              className={isOver ? 'fill-caffeine-over' : 'fill-brand'}
            />
            <Dot x={nowX} y={y(now.mg)} className="fill-brand" />
          </>
        );
      }}
    </ChartFrame>
  );
}

/**
 * Where a label over a mark starts, kept inside the plot, and where it ends by the width it is
 * drawn with, which is 0 until it is measured.
 */
function place(text: string, x: number, plot: Plot, charWidth: number, drawnWidth: number) {
  const width = text.length * charWidth;
  const from = Math.min(plot.right - width, Math.max(plot.left, x - width / 2));
  return { from, to: from + (drawnWidth || width) };
}

/** The first place from the left where a label of this width is clear of the marks, if any. */
function clearPlace(plot: Plot, width: number, isClear: (from: number, to: number) => boolean) {
  for (let from = plot.left + 4; from + width < plot.right; from += 8)
    if (isClear(from - 4, from + width + 4)) return from;
  return null;
}

/** Whether a line goes through a box, also between two of its points. */
function passes(
  line: readonly { x: number; y: number }[],
  { from, to, top, bottom }: { from: number; to: number; top: number; bottom: number },
) {
  return line.some((end, index) => {
    const start = line[index - 1];
    if (!start || end.x < from || start.x > to) return false;
    const width = end.x - start.x;
    const heightAt = (x: number) => start.y + ((end.y - start.y) * (x - start.x)) / width;
    // A drink goes straight up.
    const [a, b] =
      width === 0
        ? [start.y, end.y]
        : [heightAt(Math.max(start.x, from)), heightAt(Math.min(end.x, to))];
    return Math.max(a, b) > top && Math.min(a, b) < bottom;
  });
}

/** With a ring of the card around it, so it stands out where lines cross. */
function Dot({ x, y, className }: { x: number; y: number; className: string }) {
  return <circle cx={x} cy={y} r={5} strokeWidth={2} className={`stroke-card ${className}`} />;
}

/** How far Page Up and Page Down go. */
const HOUR_MS = 3_600_000;

/**
 * What the curve is at the time under the mouse, where a finger tapped, or that the arrow keys went
 * to. It only adds to the words and the table, so nothing depends on it. A finger that drags is
 * scrolling.
 */
function Readout({
  at,
  onPick,
  curve,
  scales: { plot, x, y },
  span: [start, end],
  wordsOf,
}: {
  at: number | null;
  onPick: (at: number | null) => void;
  curve: Curve;
  scales: { plot: Plot; x: (at: number) => number; y: (mg: number) => number };
  span: readonly [number, number];
  /** How much, and when. */
  wordsOf: (point: ActiveCaffeine) => readonly [string, string];
}) {
  const area = useRef<HTMLDivElement>(null);
  const isOpen = at !== null;
  useEffect(() => {
    if (!isOpen) return;
    const leave = ({ target }: Event) => {
      if (!(target instanceof Node && area.current?.contains(target))) onPick(null);
    };
    document.addEventListener('pointerdown', leave);
    return () => document.removeEventListener('pointerdown', leave);
  }, [isOpen, onPick]);
  const read = (time: number) => onPick(Math.min(end, Math.max(start, time)));
  const pick = ({ clientX, currentTarget }: { clientX: number; currentTarget: Element }) => {
    const offset = clientX - currentTarget.getBoundingClientRect().left;
    read(linearScale([plot.left, plot.right], [start, end])(offset));
  };
  const byMouse = (act: (event: PointerEvent<HTMLDivElement>) => void) => {
    return (event: PointerEvent<HTMLDivElement>) => {
      if (event.pointerType !== 'touch') act(event);
    };
  };
  const point = at === null ? null : nearestPoint(curve, at);
  const words = point && wordsOf(point);
  const onKeyDown = (event: KeyboardEvent) => {
    // Those are the browser's, such as Alt and an arrow for Back.
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Escape' && isOpen) {
      event.stopPropagation();
      onPick(null);
      return;
    }
    const from = point?.at ?? curve.now.at;
    const later = curve.points.find((each) => each.at > from)?.at ?? end;
    const earlier = curve.points.findLast((each) => each.at < from)?.at ?? start;
    const to = {
      ArrowRight: later,
      ArrowUp: later,
      ArrowLeft: earlier,
      ArrowDown: earlier,
      PageUp: from + HOUR_MS,
      PageDown: from - HOUR_MS,
      Home: start,
      End: end,
    }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    read(to);
  };
  const share = point ? (x(point.at) - plot.left) / (plot.right - plot.left) : 0;
  return (
    <div ref={area} className="absolute inset-0">
      <div
        role="slider"
        tabIndex={0}
        aria-label="Active caffeine by time"
        aria-valuemin={0}
        aria-valuemax={Math.round((end - start) / 60_000)}
        aria-valuenow={Math.round(((point ?? curve.now).at - start) / 60_000)}
        aria-valuetext={words ? words.join(', ') : 'Use the arrow keys to read each time'}
        {...(isOpen && { [OWN_ESCAPE]: '' })}
        onKeyDown={onKeyDown}
        onFocus={({ currentTarget }) => {
          if (!isOpen && currentTarget.matches(':focus-visible')) read(curve.now.at);
        }}
        onBlur={() => onPick(null)}
        // Beside what takes the pointer, not around it: a swipe between pages may start on a chart,
        // but not on a slider.
        className="pointer-events-none absolute -inset-1.5 rounded-xl outline-none focus-visible:ring-[3px] focus-visible:ring-ring/60"
      />
      <div
        aria-hidden
        data-part="readout"
        className="absolute inset-0"
        onPointerMove={byMouse(pick)}
        onPointerLeave={byMouse(() => onPick(null))}
        onClick={pick}
      >
        {point && words && (
          <>
            <span
              className="-translate-x-1/2 absolute w-px bg-foreground/40"
              style={{ left: x(point.at), top: plot.top, height: plot.bottom - plot.top }}
            />
            <span
              className="-translate-1/2 absolute size-2.5 rounded-full border-2 border-card bg-foreground"
              style={{ left: x(point.at), top: y(point.mg) }}
            />
            <span
              className="glass-thick pointer-events-none absolute top-0 whitespace-nowrap rounded-lg px-2.5 py-1 text-sm tabular-nums"
              // Moves from its left end to its right one as the time does, so it never leaves.
              style={{ left: x(point.at), translate: `${-share * 100}% 0` }}
            >
              <strong className="font-semibold">{words[0]}</strong>{' '}
              <span className="text-muted-foreground">{words[1]}</span>
            </span>
          </>
        )}
      </div>
    </div>
  );
}
