# The brew timer: where the code is

The timer of the brew logger, its cues and the screen lock. What it does: [spec](../spec.md#brew-timer). Rules: [web-ui.md](../rules/web-ui.md).
Paths are in `apps/web/src`.

Start in `lib/brewClock.ts`. It holds the state and all the arithmetic, takes the time as an argument and touches nothing.

| File | Has |
| --- | --- |
| `lib/brewClock.ts` | The state, its changes, `timedFields` (what a brew gets from it), the limits and the texts |
| `lib/brewTimer.ts` | The account's one timer in `localStorage`, `useBrewTimer`, the changes to it, and `watchBrewTimer`, which `routes/_app.tsx` runs for as long as someone is signed in |
| `lib/brewTimerKey.ts` | `clearBrewTimer`, for signing out (`lib/localData.ts`) |
| `components/BrewTimer` | The timer in `BrewFrame` |
| `components/TimerDigits` | The digits, here and in the dock |
| `lib/instantPress.ts` | Buttons that act as the finger lands, and ignore a wet one's second touch |
| `lib/feedback.ts`, `lib/sound.ts` | `feel(cue)`: a haptic and a synthesized sound. `lib/soundSetting.ts` and `lib/hapticsSetting.ts` say whether the user wants them |
| `lib/wakeLock.ts` | Keeping the screen on |

## Using it

- **In the logger** (`components/BrewLogger/NewBrew.tsx`): `<BrewTimer archetype brew onFill />`. `brew` is the search of `/brew` that leads back to it. `onFill` gets only the fields that changed,
  in seconds: the split at once, `brewTimeSeconds` at each pause, and null for each it had filled in at Reset. Undo gives them again, maybe after the logger has closed, so
  it has to write to the draft and not to a component's state. A saved brew that is edited has no timer: it is the draft's.
- **The bag, brewer or address changes while it runs:** `moveBrewTimer({ archetype, brew })`. Another archetype drops the split. The timer keeps its own copy of both, for the label, the cue and the dock.
- **Save:** `pauseBrewTimer()`, which returns null if it was not running, then `timedFields(getBrewTimer())` and its `pausedAt` for `brewedAt`. Then
  `resetBrewTimer()`, which returns the timer; Save's Undo gives that to `restoreBrewTimer`.
- **A change from elsewhere** starts from the stored timer, so it can find nothing to do and return null. Another tab may have been faster.

## What depends on what

- **Nothing renders while it runs.** `TimerDigits` writes to its element, ten times a second or once where there are no tenths, and not at all while it can't be seen.
- **Leaving the page banks the time** (`bankTime`): what has gone by moves to `accumulatedMs`. A clock set back while the page was closed then can't take it. While
  the page is open, `followClock` compares the wall clock with `performance.now()`.
- **A press acts on `pointerdown`**, but browsers start audio only as a touch lifts. `playSound` waits for that a moment, and `allowSound` in the release lets it go on.
  Starting keeps the audio open for 30 s, because nobody taps at 25 s.
- **`brewTimerSchema` is what a reload reads.** A stored timer that no longer fits it is lost, so new fields need a `.catch` or a default.
