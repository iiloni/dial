/** The arithmetic every hand-drawn chart needs. The parts it is drawn with are in `components/Chart`. */

export type Scale = (value: number) => number;

/** Maps a range of values onto a range of pixels. A range of nothing lies at its start. */
export function linearScale(
  [from, to]: readonly [number, number],
  [start, end]: readonly [number, number],
): Scale {
  const span = to - from;
  return (value) => (span === 0 ? start : start + ((value - from) / span) * (end - start));
}

/** Round numbers from at or below `min` to at or above `max`, about `count` steps of them. */
export function niceTicks(min: number, max: number, count = 4) {
  const rough = (max - min) / count;
  if (!(rough > 0)) return [min];
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = ([1, 2, 5].find((each) => each * power >= rough * 0.999) ?? 10) * power;
  const first = Math.floor(min / step + 1e-9);
  const last = Math.ceil(max / step - 1e-9);
  // Divided out rather than added up, so 0.3 is not 0.30000000000000004.
  return Array.from({ length: last - first + 1 }, (_, index) =>
    Number(((first + index) * step).toPrecision(12)),
  );
}

/** A line through points, in pixels to one decimal. */
export const linePath = (points: readonly { x: number; y: number }[]) =>
  points.map(({ x, y }, index) => `${index ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');
