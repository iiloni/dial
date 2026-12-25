interface ImportMetaEnv {
  readonly DIAL_CHANNEL: 'stable' | 'preview' | 'dev';
  /** The server a bundled development app is pinned to. */
  readonly DIAL_DEV_SERVER_URL?: string;
}
