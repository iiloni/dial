import { createFileRoute, redirect } from '@tanstack/react-router';
import { useEffect } from 'react';
import { toast } from 'sonner';
import { AppShell } from '@/components/AppShell/AppShell';
import { arrivedBySwitching, followAccountChanges } from '@/lib/accounts';
import { getAuthToken, getSignedInUser } from '@/lib/auth';
import { watchBrewTimer } from '@/lib/brewTimer';
import { dropSavedDraft } from '@/lib/saveBrew';
import { needsServerUrl } from '@/lib/serverUrl';

/** Every page that belongs to an account. */
export const Route = createFileRoute('/_app')({
  beforeLoad: ({ location }) => {
    if (needsServerUrl())
      throw redirect({ to: '/setup', search: { redirect: location.href }, hash: location.hash });
    if (!getAuthToken()) throw redirect({ to: '/login', search: { redirect: location.href } });
  },
  component: App,
});

function App() {
  // A tab whose account signs out elsewhere moves on to another (Throw's ADR 0016).
  useEffect(followAccountChanges, []);
  useEffect(watchBrewTimer, []);
  useEffect(dropSavedDraft, []);
  useEffect(() => {
    // The pages look much the same for every account, so a switch says whose they are now.
    const user = getSignedInUser();
    if (user && arrivedBySwitching()) toast(`Switched to ${user.name || user.email}`);
  }, []);
  return <AppShell />;
}
