import { useRef } from 'react';

/**
 * Closes a sheet and does one thing with it, once: a sheet can still be tapped while it slides
 * away, and a double tap must not add two.
 */
export function useOnce(close: () => void) {
  const isDone = useRef(false);
  return (act: () => void) => {
    if (isDone.current) return;
    isDone.current = true;
    close();
    act();
  };
}
