import { PASSWORD_MAX, PASSWORD_MIN } from '@dial/shared';
import { KeyRound } from 'lucide-react';
import { type FormEvent, type RefObject, useEffect, useId, useRef, useState } from 'react';
import { toast } from 'sonner';
import { FormActions, FormError } from '@/components/FormParts/FormParts';
import { ManagementSurface } from '@/components/ManagementSurface/ManagementSurface';
import { SettingsRow } from '@/components/SettingsSection/SettingsSection';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SESSION_ENDED } from '@/lib/account';
import { authClient, getSignedInUser } from '@/lib/auth';
import { haptics } from '@/lib/haptics';
import { updateSyncStatus } from '@/lib/syncStatus';
import { holdUpdateReload } from '@/lib/useUpdateReloadBlocked';

const EMPTY = { current: '', next: '', confirmation: '' };

export function ChangePassword({
  disabled = false,
  onChanged,
}: {
  disabled?: boolean;
  onChanged?: () => void;
}) {
  const formId = useId();
  const field = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(EMPTY);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const unsaved = open && Object.values(draft).some((value) => value !== '');
  useEffect(() => (unsaved ? holdUpdateReload() : undefined), [unsaved]);

  function reset() {
    setOpen(false);
    setDraft(EMPTY);
    setError(null);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (!draft.current) return setError('Enter your current password.');
    if (draft.next.length < PASSWORD_MIN || draft.next.length > PASSWORD_MAX)
      return setError(`Use a password between ${PASSWORD_MIN} and ${PASSWORD_MAX} characters.`);
    if (draft.next !== draft.confirmation) return setError('The new passwords do not match.');
    setPending(true);
    setError(null);
    try {
      // The answer carries this device's new token; the auth client keeps it.
      const result = await authClient.changePassword({
        currentPassword: draft.current,
        newPassword: draft.next,
        revokeOtherSessions: true,
      });
      if (result.error) {
        setError(
          result.error.status === 401
            ? SESSION_ENDED
            : result.error.message || 'Could not change your password.',
        );
        return;
      }
      // The old session's requests can be refused before the new token arrives; this device
      // is signed in on the new one.
      updateSyncStatus({ signedOut: false });
      reset();
      onChanged?.();
      haptics.success();
      toast.success('Password changed');
    } catch {
      setError('Could not change your password. Check your connection and try again.');
    } finally {
      setPending(false);
    }
  }

  const passwordField = (
    name: keyof typeof EMPTY,
    label: string,
    ref?: RefObject<HTMLInputElement | null>,
  ) => (
    <label htmlFor={`${formId}-${name}`} className="flex flex-col gap-2 font-medium text-sm">
      {label}
      <Input
        ref={ref}
        id={`${formId}-${name}`}
        type="password"
        autoComplete={name === 'current' ? 'current-password' : 'new-password'}
        maxLength={PASSWORD_MAX}
        value={draft[name]}
        disabled={pending}
        onChange={(event) => setDraft({ ...draft, [name]: event.target.value })}
      />
    </label>
  );

  return (
    <SettingsRow icon={KeyRound} label="Password">
      <Button variant="outline" disabled={disabled} onClick={() => setOpen(true)}>
        Change password
      </Button>
      <ManagementSurface
        open={open}
        title="Change password"
        onClose={() => {
          if (!pending) reset();
        }}
        initialFocusRef={field}
        footer={
          <FormActions form={formId} pending={pending} label="Save password" onCancel={reset} />
        }
      >
        <p className="mb-4 text-muted-foreground text-sm">
          Use at least {PASSWORD_MIN} characters. Your other devices will be signed out.
        </p>
        <form
          id={formId}
          onSubmit={(event) => void submit(event)}
          className="flex flex-col gap-4 pb-1"
        >
          {/* For the browser's password manager to know whose password it saves. */}
          <input
            type="text"
            name="username"
            autoComplete="username"
            value={getSignedInUser()?.email ?? ''}
            readOnly
            hidden
          />
          {passwordField('current', 'Current password', field)}
          {passwordField('next', 'New password')}
          {passwordField('confirmation', 'Confirm new password')}
          <FormError error={error} />
        </form>
      </ManagementSurface>
    </SettingsRow>
  );
}
