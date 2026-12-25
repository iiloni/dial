import { useRouter } from '@tanstack/react-router';
import { useCallback } from 'react';
import { toast } from 'sonner';
import { getSignedInUser } from './auth';
import type { BrewTimer } from './brewClock';
import { brewDraftKey, type DraftKind } from './brewDraftKey';
import { type BrewDraft, brewDraftSchema, hasTyped } from './brewForm';
import { BREW_PATH, isBrewPath } from './brewPath';
import type { BrewSearch } from './brewSearch';
import { getBrewTimer, resetBrewTimer, restoreBrewTimer, useBrewTimer } from './brewTimer';
import { readPreference, removePreference, usePersistentState, writePreference } from './storage';
import { undoToast } from './undoToast';

/**
 * The account's one brew that is not saved yet, and apart from it the changes to a saved one. They
 * live in `localStorage`, written at every change, as the timer does: so they are the same in every
 * tab, and outlive a reload, a crash and iOS closing the page.
 *
 * A draft starts with the first thing that is set or with the timer. Until then the logger only
 * shows what the address asks for, and leaves nothing behind.
 */
const userId = () => getSignedInUser()?.id ?? '';
const storedSchema = brewDraftSchema.nullable();

export const useBrewDraft = (kind: DraftKind) =>
  usePersistentState(brewDraftKey(kind, userId()), storedSchema, null)[0];
export const getBrewDraft = (kind: DraftKind): BrewDraft | null =>
  readPreference(brewDraftKey(kind, userId()), storedSchema, null);

export function putBrewDraft(kind: DraftKind, draft: BrewDraft | null) {
  // Signed out meanwhile, maybe in another tab: nothing of the account may come back.
  if (!userId()) return;
  if (draft) writePreference(brewDraftKey(kind, userId()), draft);
  else removePreference(brewDraftKey(kind, userId()));
}

/** Whether the dock's Brew goes on with a brew: something was set, or timed. */
export function useUnfinishedBrew() {
  const draft = useBrewDraft('new');
  const timer = useBrewTimer();
  return draft !== null && (timer !== null || hasTyped(draft));
}

/** The same outside React, as the brew it is of. A draft that has nothing in it would only be old. */
export function getUnfinishedBrew() {
  const draft = getBrewDraft('new');
  return draft && (getBrewTimer() || hasTyped(draft)) ? draft.brew : null;
}

/** A brew that is not saved, with its timer. An edit has none. */
export type Unsaved = { kind: DraftKind; draft: BrewDraft | null; timer: BrewTimer | null };
export type OpenLogger = (brew: BrewSearch) => void;

const isWorthUndo = ({ draft, timer }: Unsaved) =>
  timer !== null || (draft !== null && hasTyped(draft));

/** Takes the timer first: a draft gone while it is still there would be made anew from it. */
export function takeUnsaved(kind: DraftKind): Unsaved {
  const draft = getBrewDraft(kind);
  const timer = kind === 'new' ? resetBrewTimer() : null;
  putBrewDraft(kind, null);
  // Its Undo would bring back a time of a brew that is gone.
  if (kind === 'new') toast.dismiss('brew-timer');
  return { kind, draft, timer };
}

let offers = 0;
/** Says that a brew was put away, with Undo. Nothing is said of one that had nothing in it. */
export function offerUnsaved(unsaved: Unsaved, said: string, open: OpenLogger) {
  if (!isWorthUndo(unsaved)) return;
  // Each has a toast of its own. A brew can be put away by the Undo of another, whose toast closes
  // right after, and would take a new one of the same id with it.
  offers++;
  undoToast(`brew-draft-${offers}`, said, () => bringBack(unsaved, open));
}

/**
 * Brings an unsaved brew back and opens it. What has been started meanwhile makes room, and can be
 * brought back in turn.
 */
export function bringBack({ kind, draft, timer }: Unsaved, open: OpenLogger) {
  const other: Unsaved = {
    kind,
    draft: getBrewDraft(kind),
    timer: kind === 'new' ? getBrewTimer() : null,
  };
  if (kind === 'new') resetBrewTimer();
  putBrewDraft(kind, draft);
  if (timer) restoreBrewTimer(timer);
  open(draft?.brew ?? timer?.brew ?? {});
  offerUnsaved(other, 'Put away the other brew', open);
}

/** Opens the logger from wherever Undo is pressed, also once the page that offered it is gone. */
export function useOpenLogger(): OpenLogger {
  const router = useRouter();
  return useCallback(
    (search) => {
      const replace = isBrewPath(router.state.location.pathname);
      void router.navigate({ to: BREW_PATH, search, replace });
    },
    [router],
  );
}
