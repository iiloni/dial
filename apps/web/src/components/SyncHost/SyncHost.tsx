import { useEffect } from 'react';
import { AppUpdatePrompt } from '@/components/AppUpdatePrompt/AppUpdatePrompt';
import { WebUpdatePrompt } from '@/components/WebUpdatePrompt/WebUpdatePrompt';
import { watchUpdates } from '@/lib/updates';
import { watchSound } from '@/lib/userSettings';
// Every signed-in page syncs and sends, whatever it shows. Not from the route's own file, which
// the sign-in page loads too: this opens the account's data.
import '@/lib/collections';

/** What sync needs on every signed-in page. It shows nothing until there is an update to offer. */
export function SyncHost() {
  useEffect(watchUpdates, []);
  useEffect(watchSound, []);
  return (
    <>
      <WebUpdatePrompt />
      <AppUpdatePrompt />
    </>
  );
}
