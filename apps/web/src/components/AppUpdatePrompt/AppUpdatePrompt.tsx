import { Capacitor } from '@capacitor/core';
import { useNavigate, useRouterState } from '@tanstack/react-router';
import { useState } from 'react';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { canInstallRelease } from '@/lib/androidUpdate';
import { haptics } from '@/lib/haptics';
import { useKnownServerVersion } from '@/lib/serverVersion';
import { usePersistentState } from '@/lib/storage';
import { useSyncStatus } from '@/lib/syncStatus';
import { useUpdateReloadBlocked } from '@/lib/useUpdateReloadBlocked';

const UPDATE_PAGE = '/settings/update';

/**
 * Tells the Android app's user that their server runs a newer release, or needs one, and leads to
 * the Update page, which installs it. An optional one is offered once. A required one put off is
 * asked for again when the app next starts, and the sync indicator goes on saying so until then.
 */
export function AppUpdatePrompt() {
  const required = useSyncStatus().incompatibility === 'client-too-old';
  const blocked = useUpdateReloadBlocked();
  const server = useKnownServerVersion();
  const available = canInstallRelease(server);
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const [requiredPutOff, setRequiredPutOff] = useState(false);
  const [putOff, setPutOff] = usePersistentState(
    'dial-android-update-put-off',
    z.string().nullable(),
    null,
  );
  const wanted = required ? !requiredPutOff : available && putOff !== server?.version;
  const dismiss = () => {
    if (required) setRequiredPutOff(true);
    // Whatever was said about this release has been said, also once it is only optional.
    if (available) setPutOff(server?.version ?? null);
  };
  return (
    <Dialog
      open={Capacitor.isNativePlatform() && wanted && !blocked && pathname !== UPDATE_PAGE}
      onOpenChange={(open) => {
        if (!open) dismiss();
      }}
    >
      <DialogContent>
        <DialogTitle>{required ? 'Update required to sync' : 'App update available'}</DialogTitle>
        <DialogDescription>
          {required
            ? 'This version of Dial can no longer sync with your server. Your changes stay on this device until you update.'
            : `Your server runs Dial ${server?.version}. Update this app to match it.`}
        </DialogDescription>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={dismiss}>
            {required ? 'Keep working offline' : 'Later'}
          </Button>
          <Button
            onClick={() => {
              haptics.selection();
              dismiss();
              void navigate({ to: UPDATE_PAGE });
            }}
          >
            Go to Update
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
