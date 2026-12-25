---
paths:
  - "apps/web/android/**"
  - "apps/web/capacitor.config.ts"
  - "apps/web/src/lib/backButton.ts"
  - "apps/web/src/lib/keyboard.ts"
  - "apps/web/src/lib/launchScreen.ts"
  - "apps/web/src/lib/localRows.ts"
  - "apps/web/src/lib/localStore.ts"
  - "apps/web/src/lib/systemBars.ts"
  - "apps/web/src/lib/wakeLock.ts"
---

# The Android app

**Read [docs/android.md](../android.md) before changing the Android app.** It has how to build it, how it differs from
the browser and what to check on a phone, since CI does not run the app.

- `./scripts/dev.sh android [--static] [--usb]` installs Dial Dev on a phone or emulator; use `--static` for bundled code
  and offline testing.
- What opens over a page, or beside it, closes on Back through `useBackHandler`. `BottomSheet` and what is in
  `components/ui` do so by themselves; anything new that Escape closes needs it.
- Nothing may restart the activity: a fold would lose what was typed. Keep `configChanges` complete (`ChannelTest`), and
  lock no orientation.
- `lib/localStore.ts` makes one `SQLiteConnection` per page. A second one's consistency check would close the first's
  databases.
- `@tanstack/capacitor-db-sqlite-persistence` is pinned to the version that uses the persistence core in `patches/`. A newer
  one brings a second core, without the fix.
- `ResumeRepaint.java` and `HapticFeedbackPlugin.java` are shared files (`shared-files.md` here). `MainActivity` is this
  app's own and calls `ResumeRepaint` from its lifecycle and `onTrimMemory`; keep those calls.
- Launcher and splash PNGs are generated (`branding.md` here). Never commit signing keys.
