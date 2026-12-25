import { Capacitor } from '@capacitor/core';
import { checkCompatibility } from './compatibility';
import { fetchServerVersion } from './serverVersion';
import { checkForWebUpdates } from './webUpdates';

/** Returning to the app checks again only after this long; switching windows is frequent. */
const RESUME_CHECK_INTERVAL = 60_000;

/** Refresh on launch and resume, so a server upgrade reaches a page that stays open. */
export function watchUpdates() {
  let lastCheck = 0;
  const check = () => {
    lastCheck = Date.now();
    // Offline neither can tell, and what the page last knew stands. The next chance to ask counts.
    checkCompatibility(true).catch(() => {
      lastCheck = Number.NEGATIVE_INFINITY;
    });
    void checkForWebUpdates();
    // The Android app updates to its server's release, so it asks which one that is.
    if (Capacitor.isNativePlatform()) fetchServerVersion().catch(() => {});
  };
  const refresh = () => {
    if (document.visibilityState === 'hidden') return;
    if (Date.now() - lastCheck >= RESUME_CHECK_INTERVAL) check();
  };
  check();
  const interval = window.setInterval(refresh, 5 * 60_000);
  window.addEventListener('online', refresh);
  window.addEventListener('focus', refresh);
  document.addEventListener('visibilitychange', refresh);
  return () => {
    window.clearInterval(interval);
    window.removeEventListener('online', refresh);
    window.removeEventListener('focus', refresh);
    document.removeEventListener('visibilitychange', refresh);
  };
}
