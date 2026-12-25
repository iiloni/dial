/** What `StorageCopyPlugin.java` adds to the page in the Android app. It answers at once. */
type StorageCopy = {
  read: (origin: string) => string | null;
  write: (origin: string, items: string) => boolean;
};
declare global {
  interface Window {
    DialStorageCopy?: StorageCopy;
  }
}

/** Counts the copies. In both, it says which one the storage has at least caught up with. */
const MARK = 'dial-storage-copy';

/**
 * Gives Android a copy of `localStorage` each time the app is left. The WebView writes it to the
 * disk up to a minute late, so swiping the app away right after a shot brought the saved brew back
 * as an unsaved one. `index.html` puts the copy back before anything reads the storage, if the mark
 * says that the WebView's own is older. Returns what stops it.
 */
export function keepStorageCopy() {
  const copy = window.DialStorageCopy;
  if (!copy) return () => {};
  // On the window, after what the document's listeners still store, such as the timer's.
  const leave = () => {
    if (document.visibilityState !== 'hidden') return;
    localStorage.setItem(MARK, String(Number(localStorage.getItem(MARK)) + 1));
    copy.write(location.origin, JSON.stringify({ ...localStorage }));
  };
  window.addEventListener('visibilitychange', leave);
  return () => window.removeEventListener('visibilitychange', leave);
}
