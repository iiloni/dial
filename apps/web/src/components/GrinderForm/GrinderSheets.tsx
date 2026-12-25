import type { Grinder } from '@dial/shared';
import { useRef, useState } from 'react';
import { FormSheet, type FormSheetProps } from '@/components/GearSheets/FormSheet';
import { cellarSheet, type Kept } from '@/lib/cellarSheets';
import { addNewGrinder } from '@/lib/gearActions';
import { updateGrinder } from '@/lib/grinders';
import { haptics } from '@/lib/haptics';
import { useDraft } from '@/lib/useDraft';
import { GrinderFields } from './GrinderFields';
import {
  type GrinderDraft,
  grinderChanges,
  grinderDraftOf,
  grinderErrors,
  grinderValues,
  newGrinderDraft,
} from './grinderDraft';

const isValid = (draft: GrinderDraft) => Object.keys(grinderErrors(draft)).length === 0;

export function NewGrinderSheet({
  open,
  restored,
  onClose,
}: FormSheetProps & { restored?: GrinderDraft }) {
  const name = useRef<HTMLInputElement>(null);
  const { draft, change, finish, discard } = useDraft(newGrinderDraft(), restored);

  function close() {
    discard(`Discarded ${draft.name.trim() || 'the new grinder'}`, (kept) =>
      cellarSheet.set({ kind: 'newGrinder', draft: kept }),
    );
    onClose();
  }

  return (
    <FormSheet
      open={open}
      title="New grinder"
      label="Add grinder"
      isValid={isValid(draft)}
      initialFocusRef={name}
      onSubmit={() => {
        finish();
        onClose();
        addNewGrinder(grinderValues(draft));
      }}
      onCancel={close}
    >
      {(tried) => (
        <GrinderFields
          folded
          nameRef={name}
          draft={draft}
          onChange={change}
          errors={tried ? grinderErrors(draft) : {}}
        />
      )}
    </FormSheet>
  );
}

/** Corrects a grinder. Its brews keep the numbers they were logged with, whatever its scale. */
export function EditGrinderSheet({
  open,
  grinder,
  restored,
  onClose,
}: FormSheetProps & { grinder: Grinder; restored?: Kept<GrinderDraft, Grinder> }) {
  // As it was when the form opened, so that only what is changed here is sent.
  const [before] = useState(restored?.before ?? grinder);
  const { draft, change, finish, discard } = useDraft(grinderDraftOf(before), restored?.draft);

  function close() {
    discard(`Discarded the changes to ${before.name}`, (kept) =>
      cellarSheet.set({ kind: 'editGrinder', id: grinder.id, kept: { draft: kept, before } }),
    );
    onClose();
  }

  return (
    <FormSheet
      open={open}
      title="Edit grinder"
      label="Save"
      isValid={isValid(draft)}
      onSubmit={() => {
        finish();
        onClose();
        const changes = grinderChanges(draft, before);
        if (!changes) return;
        updateGrinder(grinder.id, changes);
        haptics.success();
      }}
      onCancel={close}
    >
      {(tried) => (
        <GrinderFields draft={draft} onChange={change} errors={tried ? grinderErrors(draft) : {}} />
      )}
    </FormSheet>
  );
}
