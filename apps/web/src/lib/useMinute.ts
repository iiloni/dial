import { useSyncExternalStore } from 'react';

const MINUTE_MS = 60_000;
const minute = () => Math.floor(Date.now() / MINUTE_MS);

/** Calls back about twice a minute, and when a sleeping page wakes. */
export function everyMinute(listener: () => void) {
  const timer = window.setInterval(listener, MINUTE_MS / 2);
  // A sleeping tab's timers stand still.
  document.addEventListener('visibilitychange', listener);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener('visibilitychange', listener);
  };
}

/**
 * Renders again as the clock moves on, for ages and dates that an app left open would show wrong.
 * It returns the minute only to depend on: read the clock itself for the time, or what has just
 * happened lies ahead of it.
 */
export const useMinute = () => useSyncExternalStore(everyMinute, minute);

const never = () => () => {};

/** The same for what may be out of sight, which the clock leaves alone until it is `shown`. */
export const useMinuteWhile = (shown: boolean) =>
  useSyncExternalStore(shown ? everyMinute : never, minute);
