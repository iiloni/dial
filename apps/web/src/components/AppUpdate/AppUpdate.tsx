import { Capacitor } from '@capacitor/core';
import {
  androidUpdateAvailable,
  RELEASES_URL,
  REPOSITORY_URL,
  type ReleaseChannel,
  type VersionInfo,
} from '@dial/shared';
import {
  CodeXml,
  Download,
  ExternalLink,
  type LucideIcon,
  RefreshCw,
  Server,
  Smartphone,
} from 'lucide-react';
import { BrandLockup } from '@/components/BrandLockup/BrandLockup';
import { SettingsRow, SettingsSection } from '@/components/SettingsSection/SettingsSection';
import { Button } from '@/components/ui/button';
import { haptics } from '@/lib/haptics';
import { useServerVersion, type VersionFailure } from '@/lib/serverVersion';
import { useSyncStatus } from '@/lib/syncStatus';
import { useUpdateReloadBlocked } from '@/lib/useUpdateReloadBlocked';
import { reloadForWebUpdate, useWebUpdates } from '@/lib/webUpdates';

const CHANNELS: Record<ReleaseChannel, string> = {
  stable: 'Stable channel',
  preview: 'Preview channel',
  dev: 'Development build',
};
/** What this app was built as. Its server's is asked for. */
const APP: VersionInfo = {
  version: import.meta.env.DIAL_VERSION || null,
  channel: import.meta.env.DIAL_CHANNEL,
};

const FAILURES: Record<VersionFailure, string> = {
  unreachable:
    'Your server could not be reached, so Dial cannot tell whether there is a new version.',
  'signed-out': 'Your session has ended. Sign in again to look for a new version.',
  refused: 'Your server could not say whether there is a new version. Try again later.',
};

/** The Update page of Settings: the app's version and its server's, and the way to a new one. */
export function AppUpdate() {
  const { incompatibility } = useSyncStatus();
  const { server, checking, failed, check } = useServerVersion();
  const { target, reloading, error } = useWebUpdates();
  const isReloadBlocked = useUpdateReloadBlocked();
  // The Android app brings its own files: a reload gets it nothing, a newer release does.
  const isNative = Capacitor.isNativePlatform();
  const isBehind =
    incompatibility === 'client-too-old' ||
    (isNative ? androidUpdateAvailable(APP, server) : target !== null);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex justify-center py-2">
        <BrandLockup iconSize={48} />
      </div>
      <SettingsSection title="Version">
        <VersionRow icon={Smartphone} label="App" info={APP} />
        <VersionRow
          icon={Server}
          label="Server"
          info={server}
          missing={checking ? 'Checking…' : failed === 'unreachable' ? 'Not reached' : 'Unknown'}
        />
        <div className="flex flex-col items-start gap-3 px-4 py-3">
          <p role="status" className="text-muted-foreground text-sm">
            {incompatibility === 'server-too-old'
              ? 'Your server needs an update to sync with this app. Ask its admin to update Dial. Your changes stay on this device until then.'
              : incompatibility === 'client-too-old'
                ? 'This app is too old to sync with your server. Your changes stay on this device until you update.'
                : isBehind
                  ? isNative
                    ? 'A newer version is available.'
                    : 'A new version is ready.'
                  : checking
                    ? 'Looking for a new version…'
                    : failed
                      ? FAILURES[failed]
                      : 'You have the newest version from your server.'}
          </p>
          {isBehind && isNative && (
            <Button asChild>
              <a
                href={RELEASES_URL}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => haptics.selection()}
              >
                <Download aria-hidden />
                Get the new version
              </a>
            </Button>
          )}
          {isBehind && !isNative && (
            <Button
              disabled={reloading || isReloadBlocked}
              onClick={() => {
                haptics.selection();
                void reloadForWebUpdate();
              }}
            >
              <RefreshCw aria-hidden />
              {reloading ? 'Preparing update…' : 'Reload to update'}
            </Button>
          )}
          {error && (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          )}
          <Button
            variant="ghost"
            className="-ml-3"
            disabled={checking || reloading}
            onClick={() => {
              haptics.selection();
              void check();
            }}
          >
            <RefreshCw aria-hidden />
            {checking ? 'Checking…' : 'Check for updates'}
          </Button>
        </div>
      </SettingsSection>
      <SettingsSection title="Project">
        <ProjectLink href={REPOSITORY_URL} label="GitHub repository" icon={CodeXml} />
        <ProjectLink href={RELEASES_URL} label="GitHub releases" icon={Download} />
      </SettingsSection>
    </div>
  );
}

function VersionRow({
  icon,
  label,
  info,
  missing,
}: {
  icon: LucideIcon;
  label: string;
  info: VersionInfo | null;
  /** What to say while there is no `info`. */
  missing?: string;
}) {
  return (
    <SettingsRow icon={icon} label={label} description={info?.version && CHANNELS[info.channel]}>
      <span className="text-sm tabular-nums">
        {info ? (info.version ?? CHANNELS.dev) : missing}
      </span>
    </SettingsRow>
  );
}

function ProjectLink({ href, label, icon }: { href: string; label: string; icon: LucideIcon }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="outline-none first:rounded-t-2xl last:rounded-b-2xl hover:bg-foreground/[0.04] focus-visible:ring-2 focus-visible:ring-ring/70"
    >
      <SettingsRow icon={icon} label={label}>
        <ExternalLink className="size-4 text-muted-foreground" aria-hidden />
      </SettingsRow>
    </a>
  );
}
