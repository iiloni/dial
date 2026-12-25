interface ImportMetaEnv {
  readonly DIAL_CHANNEL: 'stable' | 'preview' | 'dev';
  /** The server a bundled development app is pinned to. */
  readonly DIAL_DEV_SERVER_URL?: string;
  /** Whether this is a build, which has a service worker, rather than the dev server's app. */
  readonly DIAL_WEB_BUILD: 'true' | 'false';
  /** Tells one web build from the next, as the server's `build.json` does. */
  readonly DIAL_BUILD_ID: string;
}
