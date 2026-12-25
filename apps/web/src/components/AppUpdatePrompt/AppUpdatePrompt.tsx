import { Capacitor } from '@capacitor/core';
import { RELEASES_URL } from '@dial/shared';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { haptics } from '@/lib/haptics';
import { useSyncStatus } from '@/lib/syncStatus';
import { useUpdateReloadBlocked } from '@/lib/useUpdateReloadBlocked';

/**
 * Tells the Android app's user where a newer version is, once the server needs one: the app cannot
 * update itself. Put off, the sync indicator goes on saying so until the app starts again.
 */
export function AppUpdatePrompt() {
  const required = useSyncStatus().incompatibility === 'client-too-old';
  const blocked = useUpdateReloadBlocked();
  const [dismissed, setDismissed] = useState(false);
  return (
    <Dialog
      open={Capacitor.isNativePlatform() && required && !dismissed && !blocked}
      onOpenChange={(open) => {
        if (!open) setDismissed(true);
      }}
    >
      <DialogContent>
        <DialogTitle>A newer version is available</DialogTitle>
        <DialogDescription>
          This version of Dial can no longer sync with your server. Your changes stay on this device
          until you install the new one.
        </DialogDescription>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={() => setDismissed(true)}>
            Keep working offline
          </Button>
          <Button asChild>
            <a
              href={RELEASES_URL}
              target="_blank"
              rel="noreferrer"
              onClick={() => haptics.selection()}
            >
              Get the new version
            </a>
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
