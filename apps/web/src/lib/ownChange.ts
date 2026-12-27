/** How long a change may take to reach the screen, on a slow phone too. */
const RECENT_MS = 1000;

const changed = new Map<string, number>();

function forgetOld() {
  const since = performance.now() - RECENT_MS;
  for (const [id, at] of changed) if (at < since) changed.delete(id);
}

/**
 * Notes the rows that somebody has just changed on this device. `write` (`lib/collections.ts`) calls
 * it for every change, its Undo too, and nothing that arrives by sync goes through there: that is how a list
 * knows which rows may move (`SlidingList`).
 */
export function noteOwnChange(ids: Iterable<string>) {
  forgetOld();
  for (const id of ids) changed.set(id, performance.now());
}

/** Whether anything was changed here a moment ago. */
export function hasOwnChange() {
  forgetOld();
  return changed.size > 0;
}

export const isOwnChange = (id: string) => changed.has(id);
