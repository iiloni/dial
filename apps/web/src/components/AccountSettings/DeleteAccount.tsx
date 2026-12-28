import { PASSWORD_MAX } from '@dial/shared';
import { Trash2 } from 'lucide-react';
import { type FormEvent, useEffect, useId, useRef, useState } from 'react';
import { FormActions, FormError } from '@/components/FormParts/FormParts';
import { ManagementSurface } from '@/components/ManagementSurface/ManagementSurface';
import { Input } from '@/components/ui/input';
import { accountApi } from '@/lib/account';
import { signOutCurrentAccount } from '@/lib/accounts';
import { haptics } from '@/lib/haptics';
import { ServerRequestError } from '@/lib/serverRequest';
import { holdUpdateReload } from '@/lib/useUpdateReloadBlocked';
import { LEAVE_ROW } from './leaveRow';

function messageFor(failure: unknown) {
  if (!(failure instanceof ServerRequestError) || failure.status === 0)
    return 'Could not reach the Dial server. Check your connection and try again.';
  // As after an answer that never arrived: the account may be gone, and what is here is not.
  if (failure.status === 401)
    return 'Your session has ended, and the account may be deleted already. Sign out to remove its data from this device.';
  return failure.message;
}

/** Deletes the account on the server, then everything of it on this device. */
export function DeleteAccount({ email, disabled }: { email: string; disabled: boolean }) {
  const formId = useId();
  const field = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Nothing may reload the page between the two halves.
  useEffect(() => (open ? holdUpdateReload() : undefined), [open]);

  function close() {
    if (pending) return;
    setOpen(false);
    setPassword('');
    setError(null);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (!password) return setError('Enter your password.');
    setPending(true);
    setError(null);
    try {
      await accountApi.delete(password);
    } catch (failure) {
      setError(messageFor(failure));
      setPending(false);
      return;
    }
    haptics.warning();
    try {
      // Loads the page again, as another account or at sign-in, so this stays pending.
      await signOutCurrentAccount(null);
    } catch {
      setError('Your account is deleted. Sign out to remove its data from this device too.');
      setPending(false);
    }
  }

  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          haptics.toggle();
          setOpen(true);
        }}
        className={LEAVE_ROW}
      >
        <Trash2 className="size-4" aria-hidden />
        Delete account
      </button>
      <ManagementSurface
        open={open}
        title="Delete your account?"
        onClose={close}
        initialFocusRef={field}
        footer={
          <FormActions
            form={formId}
            pending={pending}
            destructive
            label="Delete account"
            busy="Deleting…"
            onCancel={close}
          />
        }
      >
        <form
          id={formId}
          onSubmit={(event) => void submit(event)}
          className="flex flex-col gap-4 pb-1"
        >
          <p className="wrap-anywhere text-muted-foreground text-sm">
            Everything in {email} is deleted from the server and from this device: coffees, gear,
            recipes, brews and caffeine. This cannot be undone. Other devices are signed out, and
            keep the copy they have until you sign out on them.
          </p>
          <label htmlFor={`${formId}-password`} className="flex flex-col gap-2 font-medium text-sm">
            Your password
            <Input
              ref={field}
              id={`${formId}-password`}
              type="password"
              autoComplete="current-password"
              maxLength={PASSWORD_MAX}
              value={password}
              disabled={pending}
              onChange={(event) => setPassword(event.target.value)}
            />
          </label>
          <FormError error={error} />
        </form>
      </ManagementSurface>
    </>
  );
}
