/** Marks a focused field that Escape undoes first, such as a number being typed. */
export const OWN_ESCAPE = 'data-own-escape';

/**
 * A dialog's `onEscapeKeyDown`: leaves the key to a field that wants it. Radix hears Escape before
 * the field does, so the field cannot stop it.
 */
export function leaveOwnEscape(event: KeyboardEvent) {
  if (event.target instanceof Element && event.target.hasAttribute(OWN_ESCAPE))
    event.preventDefault();
}
