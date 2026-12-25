import type { Brewer } from '@dial/shared';
import { useEffect, useRef, useState } from 'react';
import { FormSheet, type FormSheetProps } from '@/components/GearSheets/FormSheet';
import { Button } from '@/components/ui/button';
import { updateBrewer } from '@/lib/brewers';
import { cellarSheet, type Kept } from '@/lib/cellarSheets';
import { addNewBrewer } from '@/lib/gearActions';
import { ARCHETYPE_NAMES } from '@/lib/gearText';
import { haptics } from '@/lib/haptics';
import { useDraft } from '@/lib/useDraft';
import { BrewerFields } from './BrewerFields';
import {
  type BrewerDraft,
  brewerChanges,
  brewerDraftOf,
  brewerErrors,
  brewerValues,
  type NewBrewerDraft,
  newBrewerDraft,
} from './brewerDraft';
import { KindPicker } from './KindPicker';

const isValid = (draft: BrewerDraft) => Object.keys(brewerErrors(draft)).length === 0;

/** A new brewer: what kind it is, which fills in the rest, and Add. */
export function NewBrewerSheet({
  open,
  restored,
  onClose,
}: FormSheetProps & { restored?: NewBrewerDraft }) {
  const name = useRef<HTMLInputElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const { draft, change, finish, discard } = useDraft(newBrewerDraft(), restored);
  const [picking, setPicking] = useState(draft.archetype === null);
  const { archetype, brewer } = draft;

  // Each step starts at its top, and one without a name of its own at its name.
  // biome-ignore lint/correctness/useExhaustiveDependencies: Runs as the step changes.
  useEffect(() => {
    top.current?.closest('[data-slot="scroll-area-viewport"]')?.scrollTo({ top: 0 });
    if (!picking && brewer.name === '') name.current?.focus();
  }, [picking]);

  function close() {
    discard(`Discarded ${brewer.name.trim() || 'the new brewer'}`, (kept) =>
      cellarSheet.set({ kind: 'newBrewer', draft: kept }),
    );
    onClose();
  }

  return (
    <FormSheet
      open={open}
      title={picking ? 'What do you brew with?' : 'New brewer'}
      label={picking ? null : 'Add brewer'}
      isValid={isValid(brewer)}
      onSubmit={() => {
        if (archetype === null) return;
        finish();
        onClose();
        addNewBrewer({ ...brewerValues(brewer), archetype });
      }}
      onCancel={close}
    >
      {(tried) => (
        <div ref={top} className="flex flex-col gap-5">
          {picking || archetype === null ? (
            <KindPicker
              chosen={draft}
              onPick={(picked) => {
                // The same again leaves what was filled in as it is, and a name of its own stays.
                if (picked.kind !== draft.kind || picked.archetype !== archetype) {
                  const isOwn = brewer.name.trim() !== '' && brewer.name !== draft.kind;
                  const { name: usual } = picked.brewer;
                  change({
                    ...picked,
                    brewer: { ...picked.brewer, name: isOwn ? brewer.name : usual },
                  });
                }
                setPicking(false);
              }}
            />
          ) : (
            <>
              <div className="flex items-center gap-3 rounded-2xl border bg-card py-2 pr-2 pl-4">
                <span className="wrap-anywhere min-w-0 flex-1 font-medium">
                  {ARCHETYPE_NAMES[archetype]}
                </span>
                <Button
                  type="button"
                  variant="link"
                  className="px-3"
                  aria-label="Change what it is"
                  onClick={() => {
                    haptics.selection();
                    setPicking(true);
                  }}
                >
                  Change
                </Button>
              </div>
              <BrewerFields
                folded
                archetype={archetype}
                nameRef={name}
                draft={brewer}
                onChange={(changes) => change({ brewer: { ...brewer, ...changes } })}
                errors={tried ? brewerErrors(brewer) : {}}
              />
            </>
          )}
        </div>
      )}
    </FormSheet>
  );
}

/** Corrects a brewer. The way it brews stays: that decides what its past brews mean. */
export function EditBrewerSheet({
  open,
  brewer,
  restored,
  onClose,
}: FormSheetProps & { brewer: Brewer; restored?: Kept<BrewerDraft, Brewer> }) {
  // As it was when the form opened, so that only what is changed here is sent.
  const [before] = useState(restored?.before ?? brewer);
  const { draft, change, finish, discard } = useDraft(brewerDraftOf(before), restored?.draft);

  function close() {
    discard(`Discarded the changes to ${before.name}`, (kept) =>
      cellarSheet.set({ kind: 'editBrewer', id: brewer.id, kept: { draft: kept, before } }),
    );
    onClose();
  }

  return (
    <FormSheet
      open={open}
      title="Edit brewer"
      label="Save"
      isValid={isValid(draft)}
      onSubmit={() => {
        finish();
        onClose();
        const changes = brewerChanges(draft, before);
        if (!changes) return;
        updateBrewer(brewer.id, changes);
        haptics.success();
      }}
      onCancel={close}
    >
      {(tried) => (
        <BrewerFields
          archetype={before.archetype}
          draft={draft}
          onChange={change}
          errors={tried ? brewerErrors(draft) : {}}
        />
      )}
    </FormSheet>
  );
}
