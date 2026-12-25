import { useEffect, useRef } from 'react';

/** Anything typed into, which keeps its keys. */
const FIELD = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';
/** What is open over the page and takes the keys first. The pane beside the page is neither. */
const OVERLAY = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';

export const overlayOpen = () => document.querySelector(OVERLAY) !== null;

/** Whether a key press is free for the app: not typed, not a browser's, and nothing in the way. */
export function isFreeKey(event: KeyboardEvent) {
  return !(
    event.defaultPrevented ||
    event.isComposing ||
    event.repeat ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    (event.target instanceof Element && event.target.closest(FIELD)) ||
    overlayOpen()
  );
}

/**
 * One of the keyboard shortcuts of docs/spec.md ("Platform"), such as `b` or `Escape`. It never
 * acts while a field has the focus or a dialog or menu is open.
 */
export function useShortcut(key: string, action: () => void, enabled = true) {
  const latest = useRef(action);
  latest.current = action;
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== key.toLowerCase() || !isFreeKey(event)) return;
      event.preventDefault();
      latest.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [key, enabled]);
}
