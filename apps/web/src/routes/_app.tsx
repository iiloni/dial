import { createFileRoute, Outlet, redirect } from '@tanstack/react-router';
import { useEffect } from 'react';
import { toast } from 'sonner';
import { SignOutAccountHost } from '@/components/AccountSwitcher/SignOutAccountHost';
import { SyncHost } from '@/components/SyncHost/SyncHost';
import { arrivedBySwitching, followAccountChanges } from '@/lib/accounts';
import { getAuthToken, getSignedInUser } from '@/lib/auth';

/** Every page that belongs to an account. */
export const Route = createFileRoute('/_app')({
  beforeLoad: ({ location }) => {
    if (!getAuthToken()) throw redirect({ to: '/login', search: { redirect: location.href } });
  },
  component: App,
});

function App() {
  // A tab whose account signs out elsewhere moves on to another (Throw's ADR 0016).
  useEffect(followAccountChanges, []);
  useEffect(() => {
    // The pages look much the same for every account, so a switch says whose they are now.
    const user = getSignedInUser();
    if (user && arrivedBySwitching()) toast(`Switched to ${user.name || user.email}`);
  }, []);
  return (
    <>
      <Outlet />
      <SignOutAccountHost />
      <SyncHost />
    </>
  );
}
