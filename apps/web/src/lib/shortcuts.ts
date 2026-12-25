import { useEffect, useRef } from 'react';
import { createStore } from './store';

/** Every shortcut, as the list behind `?` shows them (docs/spec.md, "Platform"). */
export const SHORTCUTS = [
  { keys: ['B'], label: 'Brew' },
  { keys: ['C'], label: 'Add caffeine' },
  { keys: ['/'], label: 'Search the cellar' },
  { keys: ['1', '2', '3'], label: 'Bar, Cellar, Insights' },
  { keys: ['Esc'], label: 'Close what is open' },
  { keys: ['?'], label: 'This list' },
] as const;

/** Whether that list is open. */
export const shortcutsHelp = createStore(false);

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
