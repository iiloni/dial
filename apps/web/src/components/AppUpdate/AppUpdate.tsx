import { Capacitor } from '@capacitor/core';
import { RELEASES_URL, REPOSITORY_URL, type ReleaseChannel, type VersionInfo } from '@dial/shared';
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
import {
  APP_VERSION,
  canInstallRelease,
  installServerRelease,
  useAndroidUpdate,
} from '@/lib/androidUpdate';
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

const FAILURES: Record<VersionFailure, string> = {
  unreachable:
    'Your server could not be reached, so Dial cannot tell whether there is a new version.',
  'signed-out': 'Your session has ended. Sign in again to look for a new version.',
  refused: 'Your server could not say whether there is a new version. Try again later.',
};

/** Why nothing syncs until one of the two is updated. */
const TOO_OLD = {
  'server-too-old':
    'Your server needs an update to sync with this app. Ask its admin to update Dial. Your changes stay on this device until then.',
  'client-too-old':
    'This app is too old to sync with your server. Your changes stay on this device until you update.',
};

/** The Update page of Settings: the app's version and its server's, and the way to a new one. */
export function AppUpdate() {
  const { incompatibility } = useSyncStatus();
  const { server, checking, failed, check } = useServerVersion();
  const { target, reloading, error: reloadError } = useWebUpdates();
  const { installing, error: installError } = useAndroidUpdate();
  const isReloadBlocked = useUpdateReloadBlocked();
  // The Android app brings its own files: a reload gets it nothing, a newer release does.
  const isNative = Capacitor.isNativePlatform();
  const canInstall = canInstallRelease(server);
  const isBehind =
    incompatibility === 'client-too-old' || (isNative ? canInstall : target !== null);
  const error = isNative ? installError : reloadError;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex justify-center">
        <BrandLockup orientation="stacked" iconSize={80} />
      </div>
      <SettingsSection title="Version">
        <VersionRow icon={Smartphone} label="App version" info={APP_VERSION} />
        <VersionRow
          icon={Server}
          label="Server version"
          info={server}
          missing={checking ? 'Checking…' : 'Unavailable'}
        />
        <div className="flex flex-col items-start gap-3 px-4 py-3">
          {incompatibility ? (
            <p role="alert" className="text-destructive text-sm">
              {TOO_OLD[incompatibility]}
            </p>
          ) : (
            <p role="status" className="text-muted-foreground text-sm">
              {isBehind
                ? isNative
                  ? 'A newer version is available.'
                  : 'A new version is ready.'
                : checking
                  ? 'Looking for a new version…'
                  : failed
                    ? FAILURES[failed]
                    : 'You have the newest version from your server.'}
            </p>
          )}
          {canInstall && (
            <>
              <Button
                disabled={checking || installing}
                onClick={() => {
                  haptics.selection();
                  void installServerRelease();
                }}
              >
                <Download aria-hidden />
                {installing ? 'Preparing update…' : `Update to ${server?.version}`}
              </Button>
              <p className="text-muted-foreground text-xs">
                Android asks you to confirm, and the first time to let Dial install updates. Your
                changes stay on this device.
              </p>
            </>
          )}
          {/* Too old for its server, which has no release this app can install by itself. */}
          {isBehind && isNative && !canInstall && (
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
            disabled={checking || reloading || installing}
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
