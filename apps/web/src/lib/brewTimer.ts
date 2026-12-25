import type { Archetype } from '@dial/shared';
import { getSignedInUser } from './auth';
import {
  type BrewTimer,
  bankTime,
  brewTimerSchema,
  ESPRESSO_CUE_MS,
  elapsedMs,
  followClock,
  isRunning,
  moveTimer,
  pauseTimer,
  resumeTimer,
  type Seen,
  splitTimer,
  startTimer,
} from './brewClock';
import type { BrewSearch } from './brewSearch';
import { brewTimerKey } from './brewTimerKey';
import { feel } from './feedback';
import {
  readPreference,
  removePreference,
  rereadPreferences,
  usePersistentState,
  watchPreferences,
  writePreference,
} from './storage';
import { createWakeLock } from './wakeLock';

/**
 * The account's one brew timer. It lives in `localStorage`, written at every change, so it is the
 * same in every tab and outlives a reload, a crash and iOS closing the page. Each account has its
 * own, under a key that names it.
 *
 * Every change starts from what is stored now, not from what a component last drew: another tab
 * may have been faster. One that no longer fits, such as pausing a paused timer, does nothing.
 */
const NOBODY = brewTimerKey('');
const ownKey = () => brewTimerKey(getSignedInUser()?.id ?? '');

const storedSchema = brewTimerSchema.nullable();

export const useBrewTimer = () => usePersistentState(ownKey(), storedSchema, null)[0];
export const getBrewTimer = (): BrewTimer | null => readPreference(ownKey(), storedSchema, null);

function store(timer: BrewTimer | null) {
  const key = ownKey();
  // Signed out meanwhile, maybe in another tab: nothing of the account may come back.
  if (key === NOBODY) return;
  if (timer) writePreference(key, timer);
  else removePreference(key);
}

/** What this page last saw of the running timer, for `followClock`. */
let seen: Seen | null = null;

/** The timer by the clock as it is now, set right first if the clock was set back. */
function onTime(timer: BrewTimer) {
  const followed = followClock(timer, seen, { wall: Date.now(), steady: performance.now() });
  seen = followed.seen;
  return followed.timer;
}

/** How far a timer has got now. Drawing it calls this, so it only writes when the clock jumped. */
export function readElapsedMs(timer: BrewTimer) {
  const followed = onTime(timer);
  if (followed !== timer) {
    const stored = getBrewTimer();
    // Only its times: the one drawn can be older, without a split that was just marked.
    if (stored?.run === timer.run && isRunning(stored)) {
      const { accumulatedMs, startedAt } = followed;
      store({ ...stored, accumulatedMs, startedAt });
    }
  }
  return elapsedMs(followed, Date.now());
}

function change(update: (timer: BrewTimer) => BrewTimer) {
  const stored = getBrewTimer();
  if (!stored) return null;
  const timer = onTime(stored);
  const next = update(timer);
  if (next === timer) return null;
  store(next);
  return next;
}

/**
 * How long ago a press happened, by its event. The page can be busy when a finger lands, and the
 * time that counts is the finger's.
 */
export function pressAge(event: { timeStamp: number }) {
  const age = Math.round(performance.now() - event.timeStamp);
  return age >= 0 && age < 1000 ? age : 0;
}

/** Each returns the timer as it now is, or null if there was nothing to do. */
export function startBrewTimer(archetype: Archetype, brew: BrewSearch, age = 0) {
  if (getBrewTimer() || ownKey() === NOBODY) return null;
  const timer = startTimer(archetype, brew, Date.now() - age);
  store(timer);
  return timer;
}
export const pauseBrewTimer = (age = 0) => change((timer) => pauseTimer(timer, Date.now() - age));
export const resumeBrewTimer = (age = 0) => change((timer) => resumeTimer(timer, Date.now() - age));
export const splitBrewTimer = (age = 0) => change((timer) => splitTimer(timer, Date.now() - age));

/** Puts the split back to where it was, if this is still the timer it was moved on. */
export const restoreSplit = ({ id, splitMs }: BrewTimer) =>
  change((timer) => (timer.id === id ? { ...timer, splitMs } : timer));

/** Follows the brew when its bag, brewer or address changes under a timer. */
export const moveBrewTimer = (to: Partial<Pick<BrewTimer, 'archetype' | 'brew'>>) =>
  change((timer) => moveTimer(timer, to));

/** Takes the timer away and returns it, for Undo. */
export function resetBrewTimer() {
  const timer = getBrewTimer();
  if (timer) store(null);
  return timer;
}

/** Brings a timer back after a reset. One that ran then has run on. A newer one stays. */
export function restoreBrewTimer(timer: BrewTimer) {
  if (getBrewTimer()) return false;
  store(timer);
  return true;
}

/** A cue that a sleeping device only gets round to later says nothing true any more. */
const LATE_CUE_MS = 1000;
/** After an hour a phone may sleep as it is used to: nobody watches a cold brew. */
export const AWAKE_MS = 3_600_000;

/**
 * What a running timer needs whichever page is open: the screen kept on, the cue at 25 s, and its
 * time put away as the page is left. Called once, while someone is signed in.
 */
export function watchBrewTimer() {
  const wakeLock = createWakeLock();
  let next = 0;
  const lookAgainIn = (ms: number, look: () => void) => {
    window.clearTimeout(next);
    next = window.setTimeout(look, ms);
  };

  const follow = () => {
    window.clearTimeout(next);
    const timer = getBrewTimer();
    const visible = document.visibilityState === 'visible';
    if (!timer || !isRunning(timer) || !visible) return wakeLock.set(false);
    const ms = readElapsedMs(timer);
    // Asks again each time: the browser may have let go of it.
    wakeLock.set(ms < AWAKE_MS);
    if (timer.archetype === 'espresso' && ms < ESPRESSO_CUE_MS)
      lookAgainIn(ESPRESSO_CUE_MS - ms, reachCue);
    else if (ms < AWAKE_MS) lookAgainIn(AWAKE_MS - ms, follow);
  };
  const reachCue = () => {
    const timer = getBrewTimer();
    if (timer && isRunning(timer)) {
      const late = readElapsedMs(timer) - ESPRESSO_CUE_MS;
      if (late >= 0 && late < LATE_CUE_MS) feel('reached');
    }
    follow();
  };
  const leave = () => void change((timer) => bankTime(timer, Date.now()));
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') leave();
    // A page that was frozen gets no word of what other tabs stored meanwhile.
    else rereadPreferences();
    follow();
  };

  const stop = watchPreferences(follow);
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pageshow', onVisibility);
  window.addEventListener('pagehide', leave);
  follow();
  return () => {
    stop();
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('pageshow', onVisibility);
    window.removeEventListener('pagehide', leave);
    window.clearTimeout(next);
    wakeLock.set(false);
  };
}
