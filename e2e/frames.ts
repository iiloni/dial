// Which of the frames that `watchFrames` (paint.ts) recorded are wrong. Apart from what reads their
// pixels, so that scripts/frames.test.ts can give it frames that no browser paints on demand.

export type Frame = {
  /** When Chromium says it was painted, in seconds. */
  at: number;
  /** The app had drawn by then: the frame has the mark that goes on the page with its first content. */
  drawn: boolean;
  /** All of one color. */
  empty: boolean;
  /** How much of it is painted, from 0 to 1. */
  share: number;
  /** Has the colors of the scheme that was not asked for. */
  otherScheme: boolean;
};

/**
 * Says what is wrong with frames, given in the order they arrived: hardly painted, in the other scheme's
 * color, or empty after the app had something to see.
 *
 * Neither their order nor their times can be trusted alone. Chromium can hand over two frames the wrong
 * way round, and can stamp one from before the app drew tens of milliseconds late. So a frame is empty
 * "after" another only when it both arrived later and has no earlier time, and only a frame with the
 * mark is one of the app's. What this can't see is an empty frame that changed places, in either way,
 * with the only frame with content before it.
 */
export function wrongFrames(frames: Frame[]) {
  const wrong: string[] = [];
  /** The earliest time of a frame with something of the app to see, of those that have arrived. */
  let filledAt = Number.POSITIVE_INFINITY;
  for (const [index, { at, drawn, empty, share, otherScheme }] of frames.entries()) {
    const name = `frame ${index + 1} of ${frames.length}`;
    // The smallest page that a fold leaves in the largest frame fills a third of it. With less
    // than a quarter there is too little to judge, so it never passes as good.
    if (share < 0.25) {
      wrong.push(`${name} has only ${Math.round(share * 100)}% of it painted`);
      continue;
    }
    if (otherScheme) wrong.push(`${name} is in the other scheme`);
    if (empty && at >= filledAt) wrong.push(`${name} is empty`);
    if (drawn && !empty) filledAt = Math.min(filledAt, at);
  }
  if (filledAt === Number.POSITIVE_INFINITY) wrong.push('Nothing was painted');
  return wrong;
}
