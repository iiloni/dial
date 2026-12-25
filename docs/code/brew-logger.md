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
| `lib/saveBrew.ts` | `saveNewBrew` and `saveBrewEdit`, with their Undo |
| `lib/brewAdvice.ts` | `setTaste` and `adviceFor`: a taste with the recommendation that goes with it. `setNextGrind` is Streamlined's Next shot |
| `lib/tasteQuestion.ts` | `askTaste` and `closeTaste`: which brew is asked about |
| `components/BrewLogger` | `NewBrew` and `EditBrew`, which share `BrewHeader`, `BrewForm`, `BrewFields` and `BrewOptions` |
| `components/TasteQuestion` | `TasteQuestion`, the six buttons alone. `TasteSheet` asks after Save over any page, and the shell renders it. `NextShot` |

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

## Where to add

- **A field:** `valuesSchema`, `BrewField` and `FIELDS` in `brewForm.ts`, and how it is drawn in `BrewFields.tsx`.
- **The steps of Guided:** the marked place between `BrewHeader` and `BrewForm` in `NewBrew.tsx`. Locking a field is for `BrewFields`.
- **The advice after a taste:** the marked place in `TasteSheet.tsx`, where Guided now closes at once.
- **The taste of a brew that was saved before:** `TasteQuestion` with `setTaste`, or `askTaste(id)` for the sheet.

`BrewLogger.test.tsx` has Save, Undo, the draft and edits against a bar in memory, `brewForm.test.ts` each change to a draft, and `e2e/brew-logger.spec.ts` what needs
a real device: offline, reload, folding, two tabs, two accounts and every page size.
