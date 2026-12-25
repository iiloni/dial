import { type ReactNode, useEffect, useState } from 'react';

/** Longer than any sheet takes to slide away. */
const GONE_MS = 1000;

/**
 * Draws a sheet from scratch each time it is asked for, and keeps it while it slides away, so a
 * form in it can hold plain state. Another object is another opening.
 */
export function EachOpening<T extends object>({
  sheet,
  children,
}: {
  /** What to show. Null closes it. */
  sheet: T | null;
  children: (sheet: T, open: boolean) => ReactNode;
}) {
  const [held, setHeld] = useState<{ sheet: T; opening: number } | null>(null);
  if (sheet && sheet !== held?.sheet) setHeld({ sheet, opening: (held?.opening ?? 0) + 1 });
  useEffect(() => {
    if (sheet) return;
    const timer = window.setTimeout(() => setHeld(null), GONE_MS);
    return () => window.clearTimeout(timer);
  }, [sheet]);
  return (
    held && (
      <Opening key={held.opening} wanted={sheet === held.sheet}>
        {(open) => children(held.sheet, open)}
      </Opening>
    )
  );
}

function Opening({
  wanted,
  children,
}: {
  wanted: boolean;
  children: (open: boolean) => ReactNode;
}) {
  // It has to be there before it opens, to slide in.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return children(ready && wanted);
}
