import type { Bag } from '@dial/shared';
import { useId, useState } from 'react';
import { BottomSheet } from '@/components/BottomSheet/BottomSheet';
import { DateField } from '@/components/DateField/DateField';
import { FormActions } from '@/components/FormParts/FormParts';
import type { BagFacts } from '@/lib/bagFacts';
import { updateBag } from '@/lib/bags';
import { cellarSheet, type Kept } from '@/lib/cellarSheets';
import { gramsText } from '@/lib/cellarText';
import { haptics } from '@/lib/haptics';
import { useToday } from '@/lib/useCellar';
import { useDraft } from '@/lib/useDraft';
import { useUserSettings } from '@/lib/userSettings';
import { BagDetails, BagFields } from './BagFields';
import { type BagDraft, bagChanges, bagDraftOf, bagErrors } from './bagDraft';

/** Corrects what a bag came with. What is left in it is Adjust weight's. */
export function EditBagSheet({
  open,
  facts: { bag, frozen },
  restored,
  onClose,
}: {
  open: boolean;
  facts: BagFacts;
  restored?: Kept<BagDraft, Bag>;
  onClose: () => void;
}) {
  const form = useId();
  const { currency } = useUserSettings();
  const today = useToday();
  const [tried, setTried] = useState(false);
  // As it was when the form opened, so that only what is changed here is sent.
  const [before] = useState(restored?.before ?? bag);
  const { draft, change, finish, discard } = useDraft(
    bagDraftOf(before, currency),
    restored?.draft,
  );
  const errors = bagErrors(draft);
  const isUnused = frozen === 0 && bag.remainingWeightGrams === bag.initialWeightGrams;

  function close() {
    discard('Discarded the changes', (kept) =>
      cellarSheet.set({ kind: 'editBag', id: bag.id, kept: { draft: kept, before } }),
    );
    onClose();
  }

  function submit() {
    if (Object.keys(errors).length > 0) {
      haptics.warning();
      setTried(true);
      return;
    }
    finish();
    onClose();
    const changes = bagChanges(draft, before, isUnused);
    if (!changes) return;
    updateBag(bag.id, changes);
    haptics.success();
  }

  return (
    <BottomSheet
      open={open}
      onOpenChange={(next) => !next && close()}
      title="Edit bag"
      footer={<FormActions form={form} label="Save" onCancel={close} />}
    >
      <form
        id={form}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        className="flex flex-col gap-5 pb-1"
      >
        <BagFields
          draft={draft}
          onChange={change}
          today={today}
          errors={tried ? errors : {}}
          weightHint={
            isUnused
              ? 'What it came with.'
              : `What it came with. The ${gramsText(bag.remainingWeightGrams)} on the counter stay.`
          }
        />
        <DateField
          label="Opened on"
          value={draft.openedDate}
          onChange={(openedDate) => change({ openedDate })}
          today={today}
          empty="Not opened"
        />
        <BagDetails draft={draft} onChange={change} today={today} />
      </form>
    </BottomSheet>
  );
}
