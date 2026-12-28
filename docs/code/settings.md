# Settings: where the code is

The pages under `/settings`: what the user chooses, their account, and the app's version. The frame around them and how to
add a page are in [the app shell's map](app-shell.md), users and invites in [the accounts map](accounts.md),
and Backups in [its own](backups.md).

Paths are in `apps/web/src`.

| Page | Component | Reads and writes |
| --- | --- | --- |
| Bar | `BarSettings`, its long lists in `pickers.tsx` | `lib/userSettings.ts` (mode, temperature unit, currency), `lib/bars.ts` (time zone) |
| Caffeine | `CaffeineSettings`, with `CaffeinePresets` and `PresetSheet` | `lib/userSettings.ts`, `lib/caffeinePresets.ts` |
| Appearance | `AppearanceSettings` | `lib/theme.ts`, `lib/clock.ts` (time format), `lib/hapticsSetting.ts`, `lib/userSettings.ts` (sound) |
| Trash | `Trash` | [Deleted brews and drinks](brews.md#the-trash) |
| Account | `AccountSettings`, with a file for each thing to change | `lib/account.ts`, and Better Auth's client in `lib/auth.ts` for the name and password |
| Update | `AppUpdate` | `lib/serverVersion.ts`, `lib/webUpdates.ts`, `lib/androidUpdate.ts` |

## Reading a setting

- **In a component:** `useUserSettings()` has every setting, with the default for a user who has not changed any. `useMode()` is
  `streamlined` until one is chosen; only the first-run question needs the null that `useUserSettings().mode` then has.
- **A temperature:** `useTemperature()`. `format(celsius)` is for text, `show` and `store` are a stepper's two directions. Rows are
  always in °C.
- **Quick amounts:** `useCaffeinePresets()`. What changes them first asks `useCanChangePresets()`: on a device that never had the account's
  list, a change would replace it with one made from the defaults.
- **Outside React:** `getUserSettings()`. What makes a sound asks `soundOn()` (`lib/soundSetting.ts`) and what vibrates goes through
  `lib/haptics.ts`, so that neither opens the account's data. `SyncHost` keeps `soundOn` at the user's row.
- **A time of day:** the functions in `lib/clock.ts`, or `timeText` and `hourText` (`lib/caffeineText.ts`) in the bar's zone. A component that
  shows one calls `useHour12()`, to be drawn again when the format changes. A field for a time is the browser's own and follows the system instead.
- `isAwaited` is true while the account's own settings may still be on the way. A control waits for it; a page that only reads does not.

## Writing one

`updateUserSettings({ field })`, with only what changed: every field is its own change, so two made at once both stand, from two
tabs too and before there is a row. The presets are one field. Change them through `lib/caffeinePresets.ts`, which starts from the
list as it is then.

A control that passes through values, such as a held stepper, takes `useSettledValue` (`lib/settledValue.ts`): it writes the one it
rests on, and when the page goes away.

Theme, time format and haptics belong to the device and are in `localStorage`. The Haptics row shows only where the device can vibrate.

## Account

Name, password, sessions and deletion need the server's answer, so they go through `serverRequest` and not the outbox.
`useAccountLocked` says why they cannot be changed now. The routes are in `apps/server/src/routes/account.ts`.

Deleting the account ends in `signOutCurrentAccount` (`lib/accounts.ts`), the same as signing out, so what the device keeps goes in one
place. Another device keeps its copy until somebody signs out on it.

## Versions

`DIAL_VERSION` is a build argument of the `Dockerfile`. The web build has it as `import.meta.env.DIAL_VERSION`, and the server
answers its own with its channel at `GET /api/updates`, whatever protocol the app speaks. Without it the page says "Development build". It compares
nothing: whether a newer build waits is the service worker's to say (`lib/webUpdates.ts`). The Android app compares its release with the
server's (`lib/androidUpdate.ts`) and installs the server's through `AppUpdatesPlugin.java`. `AppUpdatePrompt` offers it elsewhere in the app. A server
without a release has nothing to install. Its build and Gradle's read the same `DIAL_VERSION`.
