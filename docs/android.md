# The Android app

A [Capacitor](https://capacitorjs.com) shell around the web app, in `apps/web/android`, after Bounce's. It needs
Android 7 (API 24) or later, with an Android System WebView of version 111 or later: that is what Vite builds for, as for a
browser. A phone gets it from the Play Store. An older one shows a message instead of the app (`index.html`).

| Channel | Name | Application ID |
| --- | --- | --- |
| `stable` | Dial | `org.iloni.dial` |
| `preview` | Dial Preview | `org.iloni.dial.preview` |
| `dev` | Dial Dev | `org.iloni.dial.dev` |

Each channel is a product flavor with its own source set, so they install beside each other. Their launcher icons and
launch screens are generated from `dial-brand/`, and dev and preview builds can wear the icon of an earlier channel
([branding.md](branding.md#the-brand-package)). When the server runs a newer
release of the app's channel, `AppUpdatePrompt` says so and Settings > Update installs it, through `AppUpdatesPlugin`
([releases.md](releases.md#how-clients-update)).

## Build it

Install JDK 21, and the Android SDK's platform 36, build-tools 36.0.0 and platform-tools. Set `ANDROID_HOME`, put `adb`
on your `PATH`, and connect a phone with USB debugging or start an emulator.

```bash
./scripts/dev.sh android                 # live reload from this worktree's URL
./scripts/dev.sh android --usb           # the same, over an adb port forward
./scripts/dev.sh android --static        # bundled code, so it also opens offline
./scripts/dev.sh android --static --usb --target <device>
```

Each starts this checkout's stack and installs Dial Dev, whatever `DIAL_CHANNEL` says. Without `--usb` the phone must
reach the stack's URL itself; when that is `localhost`, the command forwards through adb anyway. Ctrl+C, `down` and
removing the worktree end a live-reload session.

- **Which device.** `--target`, or else `ANDROID_SERIAL`, takes a serial, the start of one, or part of the model or device
  name that `adb devices -l` shows, which is a code such as `SM_…` on Samsung phones. It must match one device. With
  neither, a person at a terminal gets the only physical device, or is asked. An agent, or anything without a terminal,
  gets the list of devices, and nothing is installed.
- **What `--static` sends.** Only what changed since the last install, when `adb` can. platform-tools 37.0.1 can't on
  Android 16 and later: it sends the whole app, and the command says so. It installs over the app that is there and never
  uninstalls it: when Android refuses the new one, the command fails, and the old one and its unsynced changes stay. Live
  reload goes through `cap run`, which does uninstall an app it cannot replace, such as one signed on another computer.
- **Other options** go to `cap run android`, or to Gradle with `--static`. Gradle gets them before the build task, so
  `clean` works, but an option of that task itself, such as `--rerun`, doesn't.

A bundled dev build sends its requests to the worktree it came from (`DIAL_DEV_SERVER_URL`) and has no server to choose.
Stable and preview builds ask for a server when they first open, and require HTTPS.

To compile without a phone:

```bash
DIAL_CHANNEL=preview pnpm --filter @dial/web android:sync
(cd apps/web/android && ./gradlew assemblePreviewDebug testPreviewDebugUnitTest)
```

Sync a channel before building it: the web build and the flavor must agree. Commit what the sync changes in
`capacitor.settings.gradle` and `app/capacitor.build.gradle`. Debug builds need no signing secrets. A stable or preview
release build refuses to start without its version, a version code in Dial's range (from 1,300,000,000) and the signing
inputs, and dev has none. CI compiles and unit-tests the debug builds of all three
([ci.md](ci.md#native-android-build)).

## How it differs from the browser

- **Data.** Rows are in a native SQLite database per account. The outbox, the session and preferences stay in the
  WebView's storage. [sync.md](sync.md#in-the-android-app) has what differs. Backups exclude all of it: a restored
  database would not match its outbox or session.
- **The last changes.** A WebView writes `localStorage` to the disk up to a minute late, and swiping the app away loses the
  rest. `lib/storageCopy.ts` gives `StorageCopy` a copy as the app is left, and `index.html` puts it back at the next start
  if the WebView's own is older.
- **Connection.** The system says whether there is one, not `navigator.onLine`. A network without the internet counts,
  because the server can be at home.
- **Server.** `/setup` asks for the server's address, or takes an invite link, which names one. It can be changed from the
  sign-in page while nobody is signed in. Accounts are stored without their server's address, so `/setup` is closed while
  there are any.
- **Pages.** The app serves itself from `https://localhost`, with no service worker. Live reload serves it from the
  stack's URL, which has no Web Locks unless it is `localhost`.
- **Launch.** The launch screen stays until the page shows this device's rows, or for three seconds (`MainActivity`).
  The main pages do that by themselves, through `MainPagePager`: a page needs only to import what it reads, and not load it
  later. Other pages let go at once. A route that lets go itself says `holdsLaunchScreen` in its `staticData`.
- **Folding.** Folding, unfolding, turning and splitting the screen never restart the activity (`configChanges` in the
  manifest), and no orientation is locked. The page lays itself out by its size, as in a browser.
- **Font size.** The system's enlarges the text alone, as in Catch, Throw and Bounce: it is the WebView's text zoom, which
  `MainActivity` sets again when it changes, since the activity lives on. Every length stays as it is, a `rem` too, where a
  browser's own font size setting enlarges both. What has to fit its text goes by `--text-zoom` in styles and `pageMeasure`
  in script (`lib/layout.ts`). Text inside an SVG is the exception: the WebView draws it at its own size, whatever its
  computed style says, so a chart's labels grow by `chart-label`. `zoomText` (`e2e/textZoom.ts`) does nearly the same in
  Chromium.
- **Keyboard and bars.** The WebView draws edge to edge and is never resized for the keyboard. `KeyboardInsets` reports the
  insets, as `--keyboard` and the `--safe-*` tokens.
- **Back.** Closes what was opened last, then goes where the dock's Back goes, and from a main page leaves the app open in
  the background. What opens over a page registers with `useBackHandler` (`lib/backButton.ts`); the shared sheet, dialog,
  menu and popover do.
- **Feedback.** `HapticFeedback` plays the device's tuned haptics. The WebView's sounds play at media volume, which silent
  and vibrate leave on, so `lib/sound.ts` asks `RingerMode` first.
- **The screen stays on** while the brew timer runs, by the same wake lock as in a browser, which the WebView has too.
- **Resume.** `ResumeRepaint` makes the WebView draw again after the app returns from the background, and after a memory
  trim handled with the window already shown.

## Validate it

CI does not run the app: the `android` project of the E2E suite is Chromium with a phone viewport. After changing the
shell, the native driver or the launch, install a bundled build and go through this on a phone or an emulator of API 36,
one with a foldable's profile for step 6.

1. Install it beside another channel. Sign in, and change the bar's time zone in Settings.
2. Stop the stack, or remove the port forward. Change it again, force-stop the app and open it. The change is there, and
   the sync indicator counts one waiting.
3. Bring the server back. The change is sent, and another browser shows it. Force-stop at once, take the server away and
   open the app: the change is still there.
4. Add a second account, switch between them and sign one out. Neither shows anything of the other, and only its database
   goes: `adb shell run-as org.iloni.dial.dev ls databases`.
5. Type in a field near the bottom of a sheet: it stays above the keyboard. Back closes the keyboard, then what is open,
   then the page, then the app.
6. Fold and unfold it with a view open, text typed and the timer running, then turn it and split the screen. Everything is
   as it was, and `adb logcat` shows no new `MainActivity`.
7. Start the timer and leave the phone alone for longer than its screen timeout. The screen stays on, and goes off as
   usual once the timer is paused.
8. Save a brew and swipe the app away at once. Opened again, the dock says Brew, not Resume. With the timer running, it
   still runs.
9. Force-stop and open the app. The launch screen gives way to the rows, with no loading text or empty page in between.
   Check painted frames (a screen recording), not the DOM.
10. Leave the app for a minute and return. The page is there at once, in both themes.
11. In Settings > Appearance, choose each app icon. The launcher shows one Dial entry with the chosen icon, and
    launching from it shows that icon on the launch screen.

An emulator draws with software, where the launch screen's animation alone can hold the page up past the three seconds.
Android 16 with a foldable's profile takes 4 GB whatever `-memory` says; `-qemu -m 3072` at the end holds it to 3.
Turn animations off to tell that from a real delay: `adb shell settings put global animator_duration_scale 0`, and `1` to
restore them. If the emulator crashes or hangs while drawing, try `-gpu swangle_indirect`. Neither says how a phone paints.
