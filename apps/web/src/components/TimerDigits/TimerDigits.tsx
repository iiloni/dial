import { useLayoutEffect, useRef } from 'react';
import { type BrewTimer, clockText, isRunning, shortClockText } from '@/lib/brewClock';
import { readElapsedMs } from '@/lib/brewTimer';

const HOUR_MS = 3_600_000;

/**
 * A timer's digits. They are written straight to the element, once for each change that can be
 * seen, so nothing renders while it runs; and not at all while the page is hidden or the digits
 * are scrolled away. `short` is for the dock: no tenths.
 * `data-hours` marks the longer text there is from an hour on.
 */
export function TimerDigits({
  timer,
  short = false,
  className,
}: {
  timer: BrewTimer | null;
  short?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    let next = 0;
    let inView = true;
    const draw = () => {
      window.clearTimeout(next);
      const ms = timer ? readElapsedMs(timer) : 0;
      const text = short ? shortClockText(ms) : clockText(ms);
      if (element.textContent !== text) element.textContent = text;
      element.toggleAttribute('data-hours', ms >= HOUR_MS);
      if (!isRunning(timer) || !inView || document.hidden) return;
      const step = short || ms >= HOUR_MS ? 1000 : 100;
      // A little past the change, or a timeout that is early by a fraction would draw the same.
      next = window.setTimeout(draw, step - (ms % step) + 2);
    };
    draw();
    if (!isRunning(timer)) return;
    document.addEventListener('visibilitychange', draw);
    const observer =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver((entries) => {
            inView = entries.at(-1)?.isIntersecting ?? true;
            draw();
          });
    observer?.observe(element);
    return () => {
      window.clearTimeout(next);
      document.removeEventListener('visibilitychange', draw);
      observer?.disconnect();
    };
  }, [timer, short]);
  return <span ref={ref} className={className} />;
}
