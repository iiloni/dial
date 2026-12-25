import { Capacitor, registerPlugin } from '@capacitor/core';
import { androidUpdateAvailable, type ReleaseChannel, type VersionInfo } from '@dial/shared';
import { fetchServerVersion } from './serverVersion';
import { createStore } from './store';

/** What this app was built as: the Android app's version is that of the web build it brings. */
export const APP_VERSION: VersionInfo = {
  version: import.meta.env.DIAL_VERSION || null,
  channel: import.meta.env.DIAL_CHANNEL,
};

/** `AppUpdatesPlugin.java`: downloads one exact release, verifies it and hands it to Android. */
const AppUpdates = registerPlugin<{
  install(options: { version: string; channel: ReleaseChannel }): Promise<void>;
}>('AppUpdates');

const state = createStore({ installing: false, error: null as string | null });
export const useAndroidUpdate = state.use;

/** Whether the server runs a newer release than this Android app, of the app's channel. */
export const canInstallRelease = (server: VersionInfo | null) =>
  Capacitor.isNativePlatform() && androidUpdateAvailable(APP_VERSION, server);

/** Installs the server's release, which Android asks the user to confirm. */
export async function installServerRelease() {
  if (state.get().installing) return;
  state.set({ installing: true, error: null });
  let error: string | null = null;
  try {
    // It may have changed since the page asked: an app newer than its server could not sync.
    const server = await fetchServerVersion().catch(() => {
      throw new Error('Your server could not say which version it runs. Connect and try again.');
    });
    if (!canInstallRelease(server) || !server.version)
      throw new Error('Your server no longer has a newer version for this app.');
    await AppUpdates.install({ version: server.version, channel: server.channel });
  } catch (caught) {
    error = caught instanceof Error ? caught.message : 'Could not update the app. Try again.';
  }
  state.set({ installing: false, error });
}
