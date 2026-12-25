import { UserRound } from 'lucide-react';
import { type FormEvent, useEffect, useId, useRef, useState } from 'react';
import { toast } from 'sonner';
import { FormActions, FormError } from '@/components/FormParts/FormParts';
import { ManagementSurface } from '@/components/ManagementSurface/ManagementSurface';
import { SettingsRow } from '@/components/SettingsSection/SettingsSection';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SESSION_ENDED } from '@/lib/account';
import { changeAccountName } from '@/lib/auth';
import { haptics } from '@/lib/haptics';
import { holdUpdateReload } from '@/lib/useUpdateReloadBlocked';

export function ChangeName({
  name,
  disabled = false,
  onChanged,
}: {
  name: string;
  disabled?: boolean;
  onChanged: () => void;
}) {
  const formId = useId();
  const field = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(name);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // An update waits for a changed name to be saved or dropped.
  const unsaved = open && draft !== name;
  useEffect(() => (unsaved ? holdUpdateReload() : undefined), [unsaved]);

  function close() {
    if (pending) return;
    setOpen(false);
    setError(null);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const next = draft.trim();
    if (!next) {
      setError('Enter a name.');
      return;
    }
    setPending(true);
    setError(null);
    try {
      const result = await changeAccountName(next);
      if (result.error) {
        setError(
          result.error.status === 401
            ? SESSION_ENDED
            : result.error.message || 'Could not change your name.',
        );
        return;
      }
      onChanged();
      setOpen(false);
      haptics.success();
      toast.success('Name changed');
    } catch {
      setError('Could not change your name. Check your connection and try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <SettingsRow icon={UserRound} label="Name" description={name || 'Not set'}>
      <Button
        variant="outline"
        disabled={disabled}
        onClick={() => {
          setDraft(name);
          setError(null);
          setOpen(true);
        }}
      >
        Change name
      </Button>
      <ManagementSurface
        open={open}
        title="Change name"
        onClose={close}
        initialFocusRef={field}
        footer={<FormActions form={formId} pending={pending} label="Save name" onCancel={close} />}
      >
        <form
          id={formId}
          onSubmit={(event) => void submit(event)}
          className="flex flex-col gap-4 pb-1"
        >
          <label htmlFor={`${formId}-name`} className="flex flex-col gap-2 font-medium text-sm">
            Name
            <Input
              ref={field}
              id={`${formId}-name`}
              autoComplete="name"
              maxLength={80}
              value={draft}
              disabled={pending}
              onChange={(event) => setDraft(event.target.value)}
            />
          </label>
          <FormError error={error} />
        </form>
      </ManagementSurface>
    </SettingsRow>
  );
}
