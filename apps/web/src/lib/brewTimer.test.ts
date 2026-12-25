import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clearBrewTimer } from './brewTimerKey';

const mocks = vi.hoisted(() => ({
  user: { id: 'ada' } as { id: string } | null,
  feel: vi.fn(),
  wake: vi.fn(),
}));
vi.mock('./auth', () => ({ getSignedInUser: () => mocks.user }));
vi.mock('./feedback', () => ({ feel: mocks.feel }));
vi.mock('./wakeLock', () => ({ createWakeLock: () => ({ set: mocks.wake }) }));

const brew = {};
const ADA = 'dial-brew-timer:ada';
let timers: typeof import('./brewTimer');
/** The app's module as a page that has just loaded has it. */
async function loadPage() {
  vi.resetModules();
  timers = await import('./brewTimer');
}
const elapsed = () => {
  const timer = timers.getBrewTimer();
  return timer && timers.readElapsedMs(timer);
};
const setVisible = (visible: boolean) => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(visible ? 'visible' : 'hidden');
  document.dispatchEvent(new Event('visibilitychange'));
};

let stop = () => {};
beforeEach(async () => {
  vi.useFakeTimers();
  localStorage.clear();
  mocks.user = { id: 'ada' };
  await loadPage();
});
afterEach(() => {
  stop();
  stop = () => {};
  vi.useRealTimers();
  vi.restoreAllMocks();
  mocks.feel.mockClear();
  mocks.wake.mockClear();
});

it('is written at every change, and goes on after a reload', async () => {
  timers.startBrewTimer('espresso', brew);
  vi.advanceTimersByTime(6000);
  timers.splitBrewTimer();
  vi.advanceTimersByTime(4000);
  await loadPage();
  expect(elapsed()).toBe(10_000);
  expect(timers.getBrewTimer()?.splitMs).toBe(6000);
  timers.pauseBrewTimer();
  await loadPage();
  vi.advanceTimersByTime(60_000);
  expect(elapsed()).toBe(10_000);
});

it('counts from when the finger landed, not from when the page got to it', () => {
  timers.startBrewTimer('espresso', brew, 120);
  expect(elapsed()).toBe(120);
  vi.advanceTimersByTime(1000);
  expect(timers.pauseBrewTimer(100)?.accumulatedMs).toBe(1020);
  expect(timers.pressAge({ timeStamp: performance.now() - 40 })).toBe(40);
  // An event without a usable time.
  expect(timers.pressAge({ timeStamp: 0 })).toBe(0);
});

it('is one timer: a second start and a change that no longer fits do nothing', () => {
  timers.startBrewTimer('espresso', brew);
  vi.advanceTimersByTime(5000);
  expect(timers.startBrewTimer('immersion', brew)).toBeNull();
  expect(timers.resumeBrewTimer()).toBeNull();
  // Paused by another tab, of which this one has drawn nothing yet.
  const stored = JSON.parse(localStorage.getItem(ADA) as string);
  localStorage.setItem(
    ADA,
    JSON.stringify({ ...stored, accumulatedMs: 4000, startedAt: null, pausedAt: Date.now() }),
  );
  expect(timers.pauseBrewTimer()).toBeNull();
  expect(elapsed()).toBe(4000);
});

it('gives each account its own, and signing out removes only that one', () => {
  timers.startBrewTimer('espresso', brew);
  mocks.user = { id: 'bob' };
  expect(timers.getBrewTimer()).toBeNull();
  timers.startBrewTimer('immersion', brew);
  clearBrewTimer('ada');
  expect(localStorage.getItem(ADA)).toBeNull();
  expect(timers.getBrewTimer()?.archetype).toBe('immersion');
});

it('writes nothing for an account that has just been signed out', () => {
  timers.startBrewTimer('espresso', brew);
  const undo = timers.resetBrewTimer();
  clearBrewTimer('ada');
  mocks.user = null;
  expect(timers.startBrewTimer('espresso', brew)).toBeNull();
  if (undo) timers.restoreBrewTimer(undo);
  window.dispatchEvent(new Event('pagehide'));
  expect(Object.keys(localStorage)).toEqual([]);
});

it('comes back from a reset as if it had run on, unless another was started', () => {
  timers.startBrewTimer('espresso', brew);
  vi.advanceTimersByTime(3000);
  const gone = timers.resetBrewTimer();
  expect(timers.getBrewTimer()).toBeNull();
  vi.advanceTimersByTime(2000);
  if (!gone) throw new Error('Nothing was reset');
  expect(timers.restoreBrewTimer(gone)).toBe(true);
  expect(elapsed()).toBe(5000);
  timers.resetBrewTimer();
  timers.startBrewTimer('pour_over', brew);
  expect(timers.restoreBrewTimer(gone)).toBe(false);
  expect(timers.getBrewTimer()?.archetype).toBe('pour_over');
});

it('goes on without storage for as long as the page lives', () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('QuotaExceededError');
  });
  timers.startBrewTimer('espresso', brew);
  vi.advanceTimersByTime(2000);
  expect(timers.pauseBrewTimer()?.accumulatedMs).toBe(2000);
});

it('makes up for a clock set back, and keeps a split that was marked meanwhile', () => {
  timers.startBrewTimer('espresso', brew);
  const drawn = timers.getBrewTimer();
  if (!drawn) throw new Error('Nothing was started');
  vi.advanceTimersByTime(8000);
  timers.readElapsedMs(drawn);
  timers.splitBrewTimer();
  vi.setSystemTime(Date.now() - 3_600_000);
  vi.advanceTimersByTime(1000);
  expect(timers.readElapsedMs(drawn)).toBe(9000);
  expect(timers.getBrewTimer()).toMatchObject({ splitMs: 8000, accumulatedMs: 9000 });
});

it('puts its time away as the page is left', () => {
  stop = timers.watchBrewTimer();
  timers.startBrewTimer('immersion', brew);
  vi.advanceTimersByTime(30_000);
  setVisible(false);
  vi.setSystemTime(Date.now() - 3_600_000);
  return loadPage().then(() => expect(elapsed()).toBe(30_000));
});

it('gives the cue at 25 s of an espresso, across a pause, and of nothing else', () => {
  stop = timers.watchBrewTimer();
  timers.startBrewTimer('espresso', brew);
  vi.advanceTimersByTime(20_000);
  timers.pauseBrewTimer();
  vi.advanceTimersByTime(20_000);
  expect(mocks.feel).not.toHaveBeenCalled();
  timers.resumeBrewTimer();
  vi.advanceTimersByTime(4999);
  expect(mocks.feel).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(mocks.feel.mock.calls).toEqual([['reached']]);
  vi.advanceTimersByTime(60_000);
  timers.resetBrewTimer();
  timers.startBrewTimer('pour_over', brew);
  vi.advanceTimersByTime(60_000);
  expect(mocks.feel).toHaveBeenCalledOnce();
});

it('gives no cue late, after the device slept over it', () => {
  stop = timers.watchBrewTimer();
  timers.startBrewTimer('espresso', brew);
  vi.advanceTimersByTime(10_000);
  setVisible(false);
  vi.advanceTimersByTime(600_000);
  setVisible(true);
  vi.advanceTimersByTime(60_000);
  expect(mocks.feel).not.toHaveBeenCalled();
});

it('keeps the screen on while it runs in sight, for an hour at most', () => {
  stop = timers.watchBrewTimer();
  const awake = () => mocks.wake.mock.lastCall?.[0];
  expect(awake()).toBe(false);
  timers.startBrewTimer('immersion', brew);
  expect(awake()).toBe(true);
  setVisible(false);
  expect(awake()).toBe(false);
  setVisible(true);
  expect(awake()).toBe(true);
  vi.advanceTimersByTime(3_600_001);
  expect(awake()).toBe(false);
  timers.resetBrewTimer();
  timers.startBrewTimer('espresso', brew);
  expect(awake()).toBe(true);
  timers.pauseBrewTimer();
  expect(awake()).toBe(false);
});
