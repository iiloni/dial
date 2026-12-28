import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { accountLabel } from '@/components/AccountAvatar/AccountAvatar';
import { ManagementSurface } from '@/components/ManagementSurface/ManagementSurface';
import { Button } from '@/components/ui/button';
import { signOutAccount } from '@/lib/accounts';
import { haptics } from '@/lib/haptics';
import { refreshAccounts, signOutRequest, unsyncedWarning } from './deviceAccounts';

/** Before a new question can be answered. The second click of a double click must not do it. */
const ASK_AGAIN_MS = 500;

/**
 * Asks before an account signs out, since that deletes its copy on the device and any change
 * that has not synced. It asks again if there are more of those once no tab can save any. It lives with the app's frame, so the list that asked can close first.
 */
export function SignOutAccountHost() {
  const request = signOutRequest.use();
  const [leaving, setLeaving] = useState(false);
  const cancel = useRef<HTMLButtonElement>(null);
  /** The question asked again that has been on screen for long enough. */
  const [answerable, setAnswerable] = useState<typeof request>(null);
  useEffect(() => {
    if (!request?.again || leaving) return;
    // The button that was pressed could not keep the focus while it was off.
    cancel.current?.focus();
    const timer = setTimeout(() => setAnswerable(request), ASK_AGAIN_MS);
    return () => clearTimeout(timer);
  }, [request, leaving]);
  const close = () => {
    if (!leaving) signOutRequest.set(null);
  };

  async function signOut() {
    if (!request) return;
    haptics.warning();
    setLeaving(true);
    try {
      // Signing out the account in use loads the page again; any other just leaves the list.
      const unsent = await signOutAccount(request.account, request.pending);
      if (unsent) {
        haptics.toggle();
        signOutRequest.set({ account: request.account, again: true, ...unsent });
        return;
      }
      signOutRequest.set(null);
      refreshAccounts();
    } catch {
      toast.error('Could not finish signing out. Try again.');
    } finally {
      setLeaving(false);
    }
  }

  return (
    <ManagementSurface
      open={request !== null}
      title={request ? `Sign out ${accountLabel(request.account)}?` : 'Sign out?'}
      onClose={close}
      footer={
        <div className="flex justify-end gap-2 pb-1">
          <Button ref={cancel} variant="ghost" disabled={leaving} onClick={close}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            disabled={leaving || (request?.again === true && answerable !== request)}
            onClick={signOut}
          >
            Sign out
          </Button>
        </div>
      }
    >
      <p aria-live="polite" className="mb-2 text-muted-foreground text-sm">
        {request?.again && request.pending !== null && 'There are new changes. '}
        {(request && unsyncedWarning(request.pending)) ??
          'This removes its data from this device. Sign in again to sync it from the server.'}
      </p>
    </ManagementSurface>
  );
}
