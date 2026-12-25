import { useEffect, useState } from 'react';
import { BOUNCE_MS } from './brewPage';

/**
 * For a button that something else takes the place of: a wet finger touches twice. While
 * `isGuarded`, what came in its place takes no touch.
 */
export function useTouchGuard() {
  const [isGuarded, setIsGuarded] = useState(false);
  useEffect(() => {
    if (!isGuarded) return;
    const timeout = setTimeout(() => setIsGuarded(false), BOUNCE_MS);
    return () => clearTimeout(timeout);
  }, [isGuarded]);
  return { isGuarded, guard: () => setIsGuarded(true) };
}
