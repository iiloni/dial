import { useRef } from 'react';

/**
 * A value as it was while `on`, for a sheet or a question that slides away: what its own button has
 * just changed would otherwise show in it on the way out.
 */
export function useHeld<T>(on: boolean, value: T): T {
  const last = useRef(value);
  if (on) last.current = value;
  return last.current;
}
