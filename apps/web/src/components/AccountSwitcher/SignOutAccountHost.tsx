import { useState } from 'react';
import { toast } from 'sonner';
import { accountLabel } from '@/components/AccountAvatar/AccountAvatar';
import { ManagementSurface } from '@/components/ManagementSurface/ManagementSurface';
import { Button } from '@/components/ui/button';
import { signOutAccount } from '@/lib/accounts';
import { haptics } from '@/lib/haptics';
import { refreshAccounts, signOutRequest } from './deviceAccounts';

/**
 * Asks before an account signs out. It lives with the app's frame, so the list that asked can
 * close first.
 */
export function SignOutAccountHost() {
  const request = signOutRequest.use();
  const [leaving, setLeaving] = useState(false);
  const close = () => {
    if (!leaving) signOutRequest.set(null);
  };

  async function signOut() {
    if (!request) return;
    haptics.warning();
    setLeaving(true);
    try {
      // Signing out the account in use loads the page again; any other just leaves the list.
      await signOutAccount(request);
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
      title={request ? `Sign out ${accountLabel(request)}?` : 'Sign out?'}
      onClose={close}
    >
      <p className="mb-5 text-muted-foreground text-sm">
        This device forgets the account. What is in it stays on the server, for when you sign in
        again.
      </p>
      <div className="flex justify-end gap-2 pb-1">
        <Button variant="ghost" disabled={leaving} onClick={close}>
          Cancel
        </Button>
        <Button variant="destructive" disabled={leaving} onClick={signOut}>
          Sign out
        </Button>
      </div>
    </ManagementSurface>
  );
}
