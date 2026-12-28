/**
 * Notes the focus inside `root` before the layout changes, and returns what puts it back after,
 * or null when it is elsewhere. A control that the new layout draws anew, such as a dock's tab,
 * is found again by its `data-focus-key`.
 */
export function noteFocus(root: HTMLElement) {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || !root.contains(active)) return null;
  const { focusKey } = active.dataset;
  const selection = selectionOf(active);
  return () => {
    const target =
      active.isConnected || !focusKey
        ? active
        : document.querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(focusKey)}"]`);
    if (!target?.isConnected || target === document.activeElement) return;
    target.focus({ preventScroll: true });
    // Also in a field that was drawn anew, which has the same text.
    if (isTextField(target)) selection?.(target);
  };
}

type TextField = HTMLInputElement | HTMLTextAreaElement;
const isTextField = (element: HTMLElement): element is TextField =>
  element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement;

/** Where the cursor stands in a field, for those that have one: a number's does not say. */
function selectionOf(element: HTMLElement) {
  if (!isTextField(element)) return null;
  const { selectionStart, selectionEnd, selectionDirection } = element;
  if (selectionStart === null) return null;
  return (field: TextField) =>
    field.setSelectionRange(selectionStart, selectionEnd, selectionDirection ?? undefined);
}
