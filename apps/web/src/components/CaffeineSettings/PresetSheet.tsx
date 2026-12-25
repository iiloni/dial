import { CAFFEINE_PRESETS_MAX, type CaffeinePreset } from '@dial/shared';
import { type FormEvent, useEffect, useId, useRef, useState } from 'react';
import { uuidv7 } from 'uuidv7';
import { FormActions, FormError } from '@/components/FormParts/FormParts';
import { ManagementSurface } from '@/components/ManagementSurface/ManagementSurface';
import { Stepper } from '@/components/Stepper/Stepper';
import { Input } from '@/components/ui/input';
import { saveCaffeinePreset } from '@/lib/caffeinePresets';
import { haptics } from '@/lib/haptics';
import { holdUpdateReload } from '@/lib/useUpdateReloadBlocked';

/** Fills in a preset, `new` or one there is. Nothing is saved before Save. */
export function PresetSheet({
  preset,
  onClose,
}: {
  preset: CaffeinePreset | 'new' | null;
  onClose: () => void;
}) {
  const formId = useId();
  const field = useRef<HTMLInputElement>(null);
  const [opened, setOpened] = useState<typeof preset>(null);
  // The last one stays drawn while the sheet closes.
  const [shown, setShown] = useState(preset);
  const [label, setLabel] = useState('');
  const [caffeineMg, setCaffeineMg] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (preset !== opened) {
    setOpened(preset);
    if (preset) {
      setShown(preset);
      setLabel(preset === 'new' ? '' : preset.label);
      setCaffeineMg(preset === 'new' ? null : preset.caffeineMg);
      setError(null);
    }
  }
  const was = shown === 'new' || shown === null ? { label: '', caffeineMg: null } : shown;
  const isDraft = preset !== null && (label !== was.label || caffeineMg !== was.caffeineMg);
  useEffect(() => (isDraft ? holdUpdateReload() : undefined), [isDraft]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = label.trim();
    if (!name) return setError('Give it a name.');
    if (caffeineMg === null) return setError('Say how much caffeine it has.');
    const id = shown === 'new' || shown === null ? uuidv7() : shown.id;
    if (!saveCaffeinePreset({ id, label: name, caffeineMg }))
      return setError(`There are already ${CAFFEINE_PRESETS_MAX} presets. Remove one first.`);
    haptics.success();
    onClose();
  }

  return (
    <ManagementSurface
      open={preset !== null}
      title={shown === 'new' ? 'New preset' : 'Edit preset'}
      initialFocusRef={field}
      onClose={onClose}
      footer={<FormActions form={formId} label="Save" onCancel={onClose} />}
    >
      <form id={formId} onSubmit={submit} className="flex flex-col gap-4 pb-1">
        <label htmlFor={`${formId}-name`} className="flex flex-col gap-2 font-medium text-sm">
          Name
          <Input
            ref={field}
            id={`${formId}-name`}
            autoComplete="off"
            maxLength={60}
            value={label}
            onChange={(event) => setLabel(event.target.value)}
          />
        </label>
        <div className="flex flex-col gap-2">
          <p className="font-medium text-sm" aria-hidden>
            Caffeine
          </p>
          <Stepper
            label="Caffeine"
            unit="mg"
            step={5}
            max={2000}
            value={caffeineMg}
            onChange={setCaffeineMg}
          />
        </div>
        <FormError error={error} />
      </form>
    </ManagementSurface>
  );
}
