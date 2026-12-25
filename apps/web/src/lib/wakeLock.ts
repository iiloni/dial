import { Capacitor, registerPlugin } from '@capacitor/core';

// A local plugin in the Android project (KeepAwakePlugin.java): the WebView has no wake lock.
const KeepAwake = registerPlugin<{ set(options: { on: boolean }): Promise<void> }>('KeepAwake');
/**
 * Keeps the screen on while it is wanted (Screen Wake Lock API). The browser lets go of the lock
 * whenever the page is hidden, and may at any time, such as on a low battery, so it is asked for
 * again at every `set(true)`, which has to come when the page does. Where there is none, or it is
 * refused, nothing else changes.
 */
export function createWakeLock() {
  if (Capacitor.isNativePlatform())
    return { set: (on: boolean) => void KeepAwake.set({ on }).catch(() => {}) };
  let wanted = false;
  let asking = false;
  let lock: WakeLockSentinel | null = null;

  async function ask() {
    if (asking || lock) return;
    asking = true;
    try {
      const got = await navigator.wakeLock?.request('screen');
      if (got && !got.released) {
        lock = got;
        got.addEventListener('release', () => {
          if (lock === got) lock = null;
        });
      }
    } catch {
      // Refused, as in a low power mode, or the page was hidden meanwhile.
    } finally {
      asking = false;
    }
    if (!wanted) letGo();
  }

  function letGo() {
    const held = lock;
    lock = null;
    void held?.release().catch(() => {});
  }

  return {
    set(next: boolean) {
      wanted = next;
      if (next) void ask();
      else letGo();
    },
  };
}
