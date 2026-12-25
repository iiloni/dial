import type { BrewLog, UpdateBrew } from '@dial/shared';
import { toast } from 'sonner';
import { uuidv7 } from 'uuidv7';
import { adviceFor } from './brewAdvice';
import { timedFields } from './brewClock';
import { bringBack, getBrewDraft, type OpenLogger, putBrewDraft, takeUnsaved } from './brewDraft';
import { type BrewDraft, timeInto, typedOf, valuesOf } from './brewForm';
import { deleteBrew, logBrew, updateBrew } from './brews';
import { getBrewTimer, pauseBrewTimer } from './brewTimer';
import { updateCaffeineEntry } from './caffeine';
import { hasNextShot } from './guidedPlan';
import { haptics } from './haptics';
import { brewLogs } from './synced/brewLogs';
import { caffeineEntries } from './synced/caffeineEntries';
import { askTaste, closeTaste } from './tasteQuestion';
import { undoToast } from './undoToast';
import { getMode } from './userSettings';

const SAVED = 'brew-saved';

function refuse(error: unknown) {
  haptics.warning();
  toast.error(error instanceof Error ? error.message : 'This brew could not be saved.');
  return false;
}

/**
 * Saves a new brew, asks how it tasted and offers Undo. Returns whether the logger is done with it,
 * which it also is when another tab, or the first of two taps, has saved it.
 *
 * `isKept` says that the logger had it from the device: gone from there, it was saved or discarded.
 */
export function saveNewBrew(shown: BrewDraft, isKept: boolean, open: OpenLogger) {
  const kept = getBrewDraft('new');
  if (brewLogs.has(shown.id) || (isKept && kept?.id !== shown.id)) return true;

  let draft = kept?.id === shown.id ? kept : shown;
  const paused = pauseBrewTimer();
  // A time typed while it ran is the better one: someone forgot to stop it.
  if (paused && draft.timedByHand !== paused.run) {
    const { brewTimeSeconds } = timedFields(paused);
    if (brewTimeSeconds !== undefined) draft = timeInto(draft, { brewTimeSeconds });
  }
  putBrewDraft('new', draft);
  const { brewedAt: _, ...values } = valuesOf(draft);
  const doneAt = getBrewTimer()?.pausedAt ?? Date.now();
  try {
    logBrew({ ...values, id: draft.id, brewedAt: new Date(doneAt).toISOString() });
  } catch (error) {
    return refuse(error);
  }
  const { timer } = takeUnsaved('new');
  haptics.success();
  askTaste(draft.id);
  undoToast(SAVED, 'Brew saved', () => {
    if (brewLogs.get(draft.id)?.deletedAt === null) deleteBrew(draft.id);
    closeTaste(draft.id);
    // The deleted brew keeps its id, so the draft needs another one.
    bringBack({ kind: 'new', draft: { ...draft, id: uuidv7() }, timer }, open);
  });
  return true;
}

/**
 * Puts away a kept brew that turns out to be saved, with its timer. A device can lose the last of
 * what it stored, as a phone whose battery dies does, and then has the brew both ways. The logger
 * would go on with it, and take the next shot for a second tap on Save. Returns what stops looking.
 */
export function dropSavedDraft() {
  const id = getBrewDraft('new')?.id;
  if (!id) return () => {};
  const look = () => {
    if (getBrewDraft('new')?.id !== id) subscription.unsubscribe();
    else if (brewLogs.has(id)) takeUnsaved('new');
  };
  // Not in the middle of a Save, which has the brew a moment before it takes the draft.
  const subscription = brewLogs.subscribeChanges(() => queueMicrotask(look), {
    includeInitialState: true,
  });
  return () => subscription.unsubscribe();
}

/** What a recommendation is worked out from, so correcting one works it out again. */
const JUDGED = [
  'doseGrams',
  'yieldGrams',
  'brewTimeSeconds',
  'grindSetting',
  'grinderId',
  'brewerId',
] as const satisfies (keyof UpdateBrew)[];

/** The fields of an edit, and what goes with them. */
function changesOf(draft: BrewDraft, row: BrewLog): UpdateBrew {
  const values = valuesOf(draft);
  const { servings: _, brewedAt, previousBrewId: __, ...typed } = typedOf(draft);
  const changes: UpdateBrew = { ...typed, ...(brewedAt && { brewedAt }) };
  if (typed.groundFrozen !== undefined || typed.freezeIntervalId !== undefined) {
    changes.groundFrozen = values.groundFrozen;
    changes.freezeIntervalId = values.freezeIntervalId;
  }
  if (
    typed.drinkStyle !== undefined ||
    typed.drinkStyleCustom !== undefined ||
    values.drinkStyle !== row.drinkStyle
  ) {
    changes.drinkStyle = values.drinkStyle;
    changes.drinkStyleCustom = values.drinkStyle === 'custom' ? values.drinkStyleCustom : null;
  }
  if (JUDGED.some((field) => changes[field] !== undefined && changes[field] !== row[field])) {
    const after = { ...row, ...changes, archetype: draft.archetype } as BrewLog;
    Object.assign(changes, adviceFor(after, row.tasteBucket));
  }
  return changes;
}

/** Saves the changes to a brew, with Undo. Only what was changed here is sent. */
export function saveBrewEdit(shown: BrewDraft) {
  const { id } = shown;
  const row = brewLogs.get(id);
  if (!row) return refuse(new Error('That brew is not on this device.'));
  const kept = getBrewDraft('edit');
  const draft = kept?.id === id ? { ...shown, ...kept, filled: shown.filled } : shown;
  const { servings } = draft.typed;
  const servingsBefore = caffeineEntries.get(id)?.servings;
  const changes = changesOf(draft, row);
  const before = Object.fromEntries(
    Object.keys(changes).map((field) => [field, row[field as keyof BrewLog]]),
  ) as UpdateBrew;
  const setServings = (value: number | undefined) => {
    if (
      value !== undefined &&
      servingsBefore !== undefined &&
      value !== caffeineEntries.get(id)?.servings
    )
      updateCaffeineEntry(id, { servings: value });
  };
  let isChanged = servings !== undefined && servings !== servingsBefore;
  try {
    if (Object.keys(changes).length > 0) isChanged = updateBrew(id, changes) !== null || isChanged;
    setServings(servings);
  } catch (error) {
    return refuse(error);
  }
  putBrewDraft('edit', null);
  haptics.success();
  // The advice was worked out again, and what was taken over from the old one no longer counts.
  if (
    isChanged &&
    getMode() === 'guided' &&
    changes.guidedRecommendation &&
    !changes.guidedAccepted &&
    // From then on it is history, and stays as it was.
    !hasNextShot(id, brewLogs.values())
  )
    askTaste(id);
  if (isChanged)
    undoToast(SAVED, 'Changes saved', () => {
      closeTaste(id);
      if (Object.keys(before).length > 0) updateBrew(id, before);
      if (servings !== undefined) setServings(servingsBefore);
    });
  return true;
}
