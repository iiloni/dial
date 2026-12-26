import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Frame, wrongFrames } from '../e2e/frames.ts';

// The rule of the page audit (e2e/audit.spec.ts) for frames that flash, on frames in the order they
// arrive. Times are in milliseconds here, from when the app first drew.

const frame = (ms: number, rest: Partial<Frame> = {}): Frame => ({
  at: 1_798_293_615 + ms / 1000,
  drawn: true,
  empty: false,
  share: 1,
  otherScheme: false,
  ...rest,
});
const content = (ms: number) => frame(ms);
const empty = (ms: number) => frame(ms, { empty: true });
/** From before the app draws: the page before it, or the dev server's strip while the styles come in. */
const before = (ms: number) => frame(ms, { drawn: false });
const emptyBefore = (ms: number) => frame(ms, { drawn: false, empty: true });

/** How a page opens on the dev server. */
const opening = [before(-1354), emptyBefore(-1307), before(-932), emptyBefore(-682)];

test('frames of a page that opens and stays are right', () => {
  assert.deepEqual(wrongFrames([...opening, empty(5), content(20), content(40)]), []);
});

test('two frames of a fade handed over the wrong way round are no flash', () => {
  // The alarm on "New grinder", with its times. Frame 7 is the dock's first, almost invisible one.
  const frames = [...opening, empty(34), content(50), empty(47), content(75), content(108)];
  assert.deepEqual(wrongFrames(frames), []);
  // The same when more than one frame overtakes it.
  assert.deepEqual(wrongFrames([...opening, content(50), content(75), empty(47)]), []);
});

test('frames from before the app draws are no flash, however late their times are', () => {
  // The alarm on "Sign in": frame 4 of 9, which is normally one from before the app draws.
  const late = [before(-900), emptyBefore(-700), before(2), emptyBefore(34)];
  const app = [content(20), content(40), content(60), content(80), content(100)];
  assert.deepEqual(wrongFrames([...late, ...app]), []);
});

test('a frame from before the app draws is no flash when it arrives late or is stamped late', () => {
  assert.deepEqual(wrongFrames([...opening, content(20), emptyBefore(4), content(40)]), []);
  assert.deepEqual(wrongFrames([...opening, emptyBefore(34), content(20), content(40)]), []);
});

test('an empty frame after content is a flash', () => {
  const said = ['frame 6 of 7 is empty'];
  assert.deepEqual(wrongFrames([...opening, content(20), empty(40), content(60)]), said);
  // Also when the document itself went, and the mark with it.
  assert.deepEqual(wrongFrames([...opening, content(20), emptyBefore(40), content(60)]), said);
  // And when nothing came after it, or its time is the same.
  assert.deepEqual(wrongFrames([content(20), empty(40)]), ['frame 2 of 2 is empty']);
  assert.deepEqual(wrongFrames([content(20), empty(20)]), ['frame 2 of 2 is empty']);
});

test('a flash is found when its frames arrive out of order', () => {
  // The empty frame after the content that followed it.
  assert.deepEqual(wrongFrames([content(20), content(60), empty(40)]), ['frame 3 of 3 is empty']);
  // The empty frame before the content just before it, with other content before both.
  assert.deepEqual(wrongFrames([content(10), empty(40), content(20), content(60)]), [
    'frame 2 of 4 is empty',
  ]);
});

test('a flash is missed when it changed places with the only content before it', () => {
  // What the rule gives up: these can't be told from the two false alarms.
  assert.deepEqual(wrongFrames([empty(40), content(20), content(60)]), []);
  assert.deepEqual(wrongFrames([content(40), empty(20), content(60)]), []);
});

test('a frame in the other scheme is wrong wherever it is', () => {
  const other = (drawn: boolean) => frame(30, { drawn, otherScheme: true });
  for (const drawn of [true, false])
    assert.deepEqual(wrongFrames([content(20), other(drawn), content(40)]), [
      'frame 2 of 3 is in the other scheme',
    ]);
});

test('a page where nothing of the app is painted is wrong', () => {
  const said = ['Nothing was painted'];
  assert.deepEqual(wrongFrames([]), said);
  assert.deepEqual(wrongFrames([...opening, empty(20), empty(40)]), said);
  // Content from before the app draws doesn't count, however late its time is.
  assert.deepEqual(wrongFrames([...opening, before(20), empty(40)]), said);
});

test('a frame that is hardly painted is wrong and proves nothing', () => {
  assert.deepEqual(wrongFrames([frame(20, { share: 0.1 }), empty(40), content(60)]), [
    'frame 1 of 3 has only 10% of it painted',
  ]);
});
