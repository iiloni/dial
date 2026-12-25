import { CAFFEINE_PRESETS_MAX, type CaffeinePreset, DEFAULT_CAFFEINE_PRESETS } from '@dial/shared';
import { getUserSettings, updateUserSettings, useUserSettings } from './userSettings';

/*
 * The presets are one field, so the last write wins for the whole list. Each change here is made to
 * the list as it is then, not to the one a form or a toast was opened on.
 */

const stored = () => getUserSettings().caffeinePresets;
const current = (): readonly CaffeinePreset[] => stored() ?? DEFAULT_CAFFEINE_PRESETS;
const store = (caffeinePresets: CaffeinePreset[] | null) => updateUserSettings({ caffeinePresets });

/** The quick amounts of the caffeine page, in the user's order. */
export function useCaffeinePresets(): readonly CaffeinePreset[] {
  return useUserSettings().caffeinePresets ?? DEFAULT_CAFFEINE_PRESETS;
}

/** Changes the preset with this id, or adds it at the end. False when the list is full. */
export function saveCaffeinePreset(preset: CaffeinePreset): boolean {
  const list = current();
  if (list.some(({ id }) => id === preset.id))
    store(list.map((each) => (each.id === preset.id ? preset : each)));
  else if (list.length < CAFFEINE_PRESETS_MAX) store([...list, preset]);
  else return false;
  return true;
}

/** Moves a preset between two others, null being an end of the list. */
export function moveCaffeinePreset(id: string, beforeId: string | null, afterId: string | null) {
  const list = current();
  const moved = list.find((preset) => preset.id === id);
  if (!moved) return;
  const rest = list.filter((preset) => preset.id !== id);
  const before = rest.findIndex((preset) => preset.id === beforeId);
  const after = rest.findIndex((preset) => preset.id === afterId);
  rest.splice(before >= 0 ? before + 1 : after >= 0 ? after : rest.length, 0, moved);
  store(rest);
}

/** Takes a preset out. Returns what puts it back in its place, as Undo does. */
export function removeCaffeinePreset(id: string): () => void {
  const was = stored();
  const list = current();
  const index = list.findIndex((preset) => preset.id === id);
  const removed = list[index];
  if (!removed) return () => {};
  const rest = list.filter((preset) => preset.id !== id);
  store(rest);
  return () => {
    const now = current();
    // Nothing has changed since: the list is again what it was, the defaults included.
    if (JSON.stringify(now) === JSON.stringify(rest)) store(was);
    else if (!now.some((preset) => preset.id === id) && now.length < CAFFEINE_PRESETS_MAX)
      store([...now.slice(0, index), removed, ...now.slice(index)]);
  };
}

/** Goes back to the presets a new user has. Returns what undoes that. */
export function restoreDefaultPresets(): () => void {
  const was = stored();
  store(null);
  return () => {
    if (!was) return;
    // With what was added since.
    const known = new Set([...was, ...DEFAULT_CAFFEINE_PRESETS].map(({ id }) => id));
    const added = current().filter(({ id }) => !known.has(id));
    store([...was, ...added].slice(0, CAFFEINE_PRESETS_MAX));
  };
}
