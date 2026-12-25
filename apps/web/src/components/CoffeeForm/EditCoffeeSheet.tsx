import type { Coffee } from '@dial/shared';
import { useId, useState } from 'react';
import { BottomSheet } from '@/components/BottomSheet/BottomSheet';
import { FormActions } from '@/components/FormParts/FormParts';
import { cellarSheet, type Kept } from '@/lib/cellarSheets';
import { updateCoffee } from '@/lib/coffees';
import { haptics } from '@/lib/haptics';
import { useDraft } from '@/lib/useDraft';
import { CoffeeFields } from './CoffeeFields';
import { type CoffeeDraft, coffeeChanges, coffeeDraftOf, coffeeErrors } from './coffeeDraft';

/** Everything about a coffee. Brews keep the names and the caffeine they were logged with. */
export function EditCoffeeSheet({
  open,
  coffee,
  restored,
  onClose,
}: {
  open: boolean;
  coffee: Coffee;
  restored?: Kept<CoffeeDraft, Coffee>;
  onClose: () => void;
}) {
  const form = useId();
  const [tried, setTried] = useState(false);
  // As it was when the form opened, so that only what is changed here is sent.
  const [before] = useState(restored?.before ?? coffee);
  const { draft, change, finish, discard } = useDraft(coffeeDraftOf(before), restored?.draft);
  const errors = coffeeErrors(draft);

  function close() {
    discard(`Discarded the changes to ${before.name}`, (kept) =>
      cellarSheet.set({ kind: 'editCoffee', id: coffee.id, kept: { draft: kept, before } }),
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
    const changes = coffeeChanges(draft, before);
    if (!changes) return;
    updateCoffee(coffee.id, changes);
    haptics.success();
  }

  return (
    <BottomSheet
      open={open}
      onOpenChange={(next) => !next && close()}
      title="Edit coffee"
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
        <CoffeeFields draft={draft} onChange={change} errors={tried ? errors : {}} />
      </form>
    </BottomSheet>
  );
}
