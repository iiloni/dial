# The brew logger: where the code is

The page that makes a brew and edits a saved one, the draft it keeps, Save with Undo, and the question after it. What it does: [spec](../spec.md#brew-logger).
What a new brew starts from: [bar.md](bar.md). The timer: [brew-timer.md](brew-timer.md). Rules: [web-ui.md](../rules/web-ui.md) and
[brews.md](../rules/brews.md). Paths are in `apps/web/src`.

Start in `lib/brewForm.ts`. It holds the draft and what each control does to it, and touches nothing.

| File | Has |
| --- | --- |
| `lib/brewForm.ts` | The draft (`filled` and `typed`), the fields of each archetype, the drink styles, Hot and Iced, another bag, brewer or grinder, ratio and strength |
| `lib/newBrew.ts` | What an address asks for, as a draft: `pairOf`, `newBrewDraft` and `filledIn`, and the predictor for a brew as it is filled in |
| `lib/brewDraft.ts`, `lib/brewDraftKey.ts` | The drafts in `localStorage`, `useUnfinishedBrew` for the dock's Resume, and putting a brew away and bringing it back (`takeUnsaved`, `offerUnsaved`, `bringBack`) |
| `lib/brewPage.ts`, `lib/brewPath.ts` | `useOpenBrew`, which every button that brews calls, and Save for the dock |
| `lib/saveBrew.ts` | `saveNewBrew` and `saveBrewEdit`, with their Undo, and `dropSavedDraft`, which puts away a kept brew that is saved already |
| `lib/brewAdvice.ts` | `setTaste` and `adviceFor`: a taste with the recommendation that goes with it. `setNextGrind` is Streamlined's Next shot |
| `lib/guidedPlan.ts` | What Guided says of an espresso before it is pulled: `guidedPlan` with the step, the field that stands out and advice that still waits, and `lockedWhy` |
| `lib/tasteQuestion.ts` | `askTaste` and `closeTaste`: which brew is asked about |
| `components/BrewLogger` | `NewBrew` and `EditBrew`, which share `BrewHeader`, `BrewForm`, `BrewFields` and `BrewOptions`. `StepCard` has Guided's four steps and `LockedRow` |
| `components/TasteQuestion` | `TasteQuestion`, the six buttons alone. `TasteSheet` asks after Save over any page, and the shell renders it. `Advice` is Guided's answer to a taste, `NextShot` Streamlined's |

## The draft

- **`filled` is what the recipe gave, and `typed` what the user or the timer set.** Another bag or brewer fills it in again and takes `typed` along, without
  what belongs to the old one: a portion to its bag, a grind to its grinder. A typed field that the archetype does not have waits, and is not saved.
- **What one choice rules out is worked out in `valuesOf`**, not written over what was set: a drink the brewer does not make, or ice in a hot brew. Going back to
  the first choice has it again. Water that Hot or Iced moves stays the recipe's, unless it was set by hand.
- **Until something is set there is no draft.** The logger works out what the address asks for at every change of the rows, with the time it was opened, so a
  predicted grind does not move with the clock. The first touch or the timer stores it, and `filled` stays from then on: the coffee is ground.
  Only the Burr & Zero Log, which the page doesn't wait for, can still correct a grind nobody has set, until the timer has run (`corrected`).
- **Every change starts from what is stored** (`update` in `NewBrew`), as the timer's do: another tab may have been faster.
- **The address follows the draft**, not the other way round. `useOpenBrew` alone puts a draft away for another brew.
- **The draft's id is its brew's**, so two Saves are one brew. A draft that is gone from the device was saved or discarded elsewhere, and its logger closes.
  Undo gives it another id, since the deleted brew keeps its own.
- There are two, `new` and `edit`: correcting an old brew must not cost the one on the way. An edit keeps only `typed`, and shows the rest from its row.
  Picking what the row has takes a change back (`correctBag`, `correctBrewer`, `correctGrinder`).
- **Each brew that is put away has a toast of its own.** Sonner closes a toast after its Undo has run, and would take a new one of the same id with it.
- `brewDraftSchema` is what a reload reads. A stored draft that no longer fits is lost, so a new field needs a `.catch` or a default.

## What depends on what

- **Save is one sequence** (`saveNewBrew`): finish the number being typed, pause the timer, log, take the timer and then the draft away, ask, offer Undo, close.
  The timer goes first, because the logger makes a draft for a timer without one.
- **A second touch of Save** lands on what has come in its place. `hasJustLeft` says so for 0.4 s, to the dock's Brew and to the question.
- **A brew time typed while the timer runs** is kept at Save, and the timer's next pause replaces it (`timedByHand`).
- `lib/brewPage.ts` is loaded before sign-in, and reads no synced rows. What does is in `startBrew.ts`, `newBrew.ts` and `saveBrew.ts`.
- **An edit is sent as it was typed**, and what a recommendation is worked out from brings the advice along (`JUDGED`).
- `BrewFrame` keeps the timer in view on an upright phone. The rule is in `styles.css`, since it depends on the height as well.

## Guided

- **`guidedPlan` judges nothing.** The advice was stored with the taste, and the plan reads it from the brew that `previousBrewId` names. "Dialed in" comes from
  `history.previousShot`, so a shot that was not tasted or had an uneven puck does not end it.
- **Advice can still wait for an answer**: it was given in Streamlined, its sheet was swiped away, or the taste changed. The step card then offers it, with **Use** and
  **Not now**, for as long as no shot has followed. A draft that was filled in from advice that has changed since is asked again, not changed: its coffee may be ground.
  `withAnswer` brings such a draft along, and puts back what the old advice had filled in.
- **A field is locked** when the plan is about another one, it has a value, and nobody has set it in this draft. Change anyway lasts as long as the page: once a value is set
  it is typed, and that is kept. It stays in its place in the list, also when setting it makes it the main one. An empty grind is never locked.
- **The sheet keeps the value the user moves to itself** until Apply, and stores it through `withValue`. Each `askTaste` starts it anew.
- **Where a tap swaps a button for something else**, `useTouchGuard` keeps that from taking a second touch: the advice where the taste was, the field where Use was.
- An edit that changes the advice opens the sheet again, since what was applied no longer counts. Once a shot has followed, nothing is asked.
- Modes differ only in what is drawn. The one exception is `adviceFor`: a grind set by hand outlives another taste in Streamlined, and in Guided only where there is no new advice.

## Where to add

- **A field:** `valuesSchema`, `BrewField` and `FIELDS` in `brewForm.ts`, and how it is drawn in `BrewFields.tsx`.
- **The taste of a brew that was saved before:** `TasteQuestion` with `setTaste`, or `askTaste(id)` for the sheet.

`BrewLogger.test.tsx` has Save, Undo, the draft and edits against a bar in memory, `brewForm.test.ts` each change to a draft, `guidedPlan.test.ts` whole sessions of shots, and `e2e/brew-logger.spec.ts` what needs
a real device: offline, reload, folding, two tabs, two accounts and every page size.
