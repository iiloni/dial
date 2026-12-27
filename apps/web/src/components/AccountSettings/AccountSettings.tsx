import { Capacitor } from '@capacitor/core';
import { LogOut, Server } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { AccountAvatar } from '@/components/AccountAvatar/AccountAvatar';
import {
  askToSignOut,
  refreshAccounts,
  signOutRequest,
} from '@/components/AccountSwitcher/deviceAccounts';
import { SettingsRow, SettingsSection } from '@/components/SettingsSection/SettingsSection';
import { useAccountLocked } from '@/lib/account';
import { signOutCurrentAccount as endSession, unsyncedChanges } from '@/lib/accounts';
import { getAccounts, getSignedInUser, type SignedInUser } from '@/lib/auth';
import { haptics } from '@/lib/haptics';
import { getServerUrl } from '@/lib/serverUrl';
import { AccountSessions } from './AccountSessions';
import { ChangeName } from './ChangeName';
import { ChangePassword } from './ChangePassword';
import { DeleteAccount } from './DeleteAccount';
import { LEAVE_ROW } from './leaveRow';

/**
 * The Account page of Settings: who is signed in, their name and password, where else they are
 * signed in, and leaving. All of it but signing out needs the server.
 */
export function AccountSettings() {
  const [user, setUser] = useState(getSignedInUser);
  // A changed password ends the other sessions, so their list is asked for again.
  const [passwordChanges, setPasswordChanges] = useState(0);
  const locked = useAccountLocked();
  return (
    <div className="flex flex-col gap-6">
      {locked && (
        <p role="status" className="px-4 text-muted-foreground text-sm">
          {locked}
        </p>
      )}
      <SettingsSection title="Signed in as">
        {user && <AccountSummary user={user} />}
        {user && (
          <ChangeName
            name={user.name}
            disabled={locked !== null}
            onChanged={() => {
              setUser(getSignedInUser());
              refreshAccounts();
            }}
          />
        )}
        {Capacitor.isNativePlatform() && (
          <SettingsRow icon={Server} label="Server" description={getServerUrl()} />
        )}
      </SettingsSection>
      <SettingsSection title="Security">
        <ChangePassword
          disabled={locked !== null}
          onChanged={() => setPasswordChanges((count) => count + 1)}
        />
      </SettingsSection>
      {locked === null && <AccountSessions key={passwordChanges} />}
      <div className="flex flex-col divide-y divide-foreground/[0.06] rounded-2xl bg-foreground/[0.05]">
        <SignOut />
        {user && <DeleteAccount email={user.email} disabled={locked !== null} />}
      </div>
    </div>
  );
}

function AccountSummary({ user }: { user: SignedInUser }) {
  return (
    <div className="flex items-center gap-3 p-4">
      <AccountAvatar {...user} className="size-12 text-lg" />
      <div className="min-w-0">
        <p className="truncate font-medium">{user.name || user.email}</p>
        {user.name && <p className="truncate text-muted-foreground text-sm">{user.email}</p>}
      </div>
    </div>
  );
}

export function SignOut() {
  const [leaving, setLeaving] = useState(false);

  async function signOut() {
    setLeaving(true);
    try {
      const account = currentAccount();
      // Asked only when there is something to lose: the button does one thing, on its own page.
      if (account && (await unsyncedChanges(account).catch(() => null)) !== 0) {
        await askToSignOut(account);
        setLeaving(false);
        return;
      }
      const unsent = await endSession(0);
      // The page loads again, unless a change was saved meanwhile.
      if (!unsent || !account) return;
      setLeaving(false);
      haptics.toggle();
      signOutRequest.set({ account, again: true, ...unsent });
    } catch {
      setLeaving(false);
      toast.error('Could not finish signing out. Try again.');
    }
  }

  return (
    <button type="button" disabled={leaving} onClick={() => void signOut()} className={LEAVE_ROW}>
      <LogOut className="size-4" aria-hidden />
      Sign out
    </button>
  );
}

function currentAccount() {
  const id = getSignedInUser()?.id;
  return getAccounts().find(({ user }) => user.id === id);
}
