import { useCallback, useEffect, useRef } from 'react';
import { flushSync } from 'react-dom';
import { noteLoggerLeft } from '@/lib/brewPage';
import { usePageBack } from '@/lib/pageBack';

/**
 * Closes the logger, once: Save closes it, and so does its draft being gone. A second step back
 * would leave the page that it was opened from as well.
 */
export function useLeaveLogger() {
  const back = usePageBack();
  const left = useRef(false);
  return useCallback(() => {
    if (left.current) return;
    left.current = true;
    noteLoggerLeft();
    back();
  }, [back]);
}

/**
 * Ends the typing of a number before what is on screen is saved or put away. A button does not take
 * the focus on iOS, so the field would only finish afterwards.
 */
export function finishTyping() {
  const { activeElement } = document;
  if (activeElement instanceof HTMLInputElement) flushSync(() => activeElement.blur());
}

/** The same as the app goes out of sight, from where the system may close it. */
export function useFinishTyping() {
  useEffect(() => {
    const onHidden = () => {
      if (document.visibilityState === 'hidden') finishTyping();
    };
    document.addEventListener('visibilitychange', onHidden);
    window.addEventListener('pagehide', finishTyping);
    return () => {
      document.removeEventListener('visibilitychange', onHidden);
      window.removeEventListener('pagehide', finishTyping);
    };
  }, []);
}
