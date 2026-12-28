# Brews and caffeine: where the code is

Brew logs, what each takes from the cellar, and everything a user drank. Fields and what each write does are in
[the data model](../data-model.md#brew), and the rules are in [brews.md](../rules/brews.md). The caffeine page has [its own map](caffeine.md).
[The Bar](bar.md) shows the last and the next brew of each bag, [History](#history-and-an-open-brew) all of them, and
[the brew logger](brew-logger.md) makes and edits them.

## Shared

Paths are in `packages/shared/src`.

| File | Has |
| --- | --- |
| `brews.ts`, `caffeineEntries.ts` | The row as a device has it, and what a create and an update may send |
| `brewWrites.ts` | `planBrew` and `planBrewEdit`: what logging, editing, deleting or restoring a brew makes of every row |
| `weights.ts` | `brewSource`, `takeDose` and `giveBackDose`: which balance a dose moves, and by how much |

Start in `brewWrites.ts`. It is pure: it is given the rows it needs and the time, and returns the brew, the bags, the portions and the
entry as they are afterwards. The server stores that and the device shows it, so the two can only differ when their rows did.

## On the server

Paths are in `apps/server/src`.

| File | Has |
| --- | --- |
| `lib/brews.ts` | `addBrew` and `editBrew`: lock, read, plan, store |
| `lib/brewRefs.ts` | What a delete in the cellar does to brews: refuse it, clear the reference, or remove the deleted ones for good |
| `routes/brews.ts`, `routes/caffeineEntries.ts` | The routes. An entry of another member answers 404, as if there were none |
| `db/demoBrews.ts` | Some weeks of brews for `./scripts/dev.sh seed`. Espresso follows a small model of a grinder and real guided advice |

Writes to brews of one bar wait for each other on the bar's row. That is what makes the order of locks simple, and one bar never has
enough of them to notice.

## On the web

Paths are in `apps/web/src/lib`.

| File | Has |
| --- | --- |
| `brews.ts` | `useBrews`, `useAllBrews`, `useBrewsWith`, `useBrew`, `logBrew`, `updateBrew`, `deleteBrew` and `restoreBrew` |
| `caffeine.ts` | `useCaffeineEntries`, `useCaffeineEntry` for the entry of a brew, and what adds, changes, deletes and restores a drink. `updateCaffeineEntry` sets the servings of a brew |
| `brewRefs.ts` | The device's half of the server's `brewRefs.ts`, and `hasBrews`, which tells a screen when to offer Archive instead of Delete. Used by the deletes in `bags.ts`, `brewers.ts` and `grinders.ts` |
| `synced/brewLogs.ts`, `synced/caffeineEntries.ts` | The collections |

A brew is one request. Its bag, portion and entry are changed inside `predict`, and the change waits until the `txid` of the answer
has streamed in each of those collections. The row on the device has `servings` until then, which is how the create request gets it.

### History and an open brew

Paths are in `apps/web/src`. Start in `components/History/History.tsx` for the list and `components/BrewView/BrewView.tsx` for a brew.

| File | Has |
| --- | --- |
| `lib/historyView.ts`, `lib/historyFilters.ts` | The filters, the brews by day and what can be filtered by. The filters stay on the device for each account |
| `components/History` | The page: `HistoryList` draws the days, `HistoryFilterSheet` the filters |
| `components/BrewRow`, `components/Rating` | A brew in a list |
| `components/LatestBrews` | The last three brews of a bag, a grinder or a brewer, with the way to all of them in History |
| `components/BrewView` | The open brew, with `BrewSession` for the shots around it |
| `lib/sessionText.ts` | What changed from one shot to the next in words, from the engine's `grindChange` |
| `lib/historyText.ts` | A brew's day, time, age, cost and caffeine in words |
| `lib/brewActions.ts` | `removeBrew`: Delete with its Undo. `bringBackBrew`: Restore from the Trash with its own |
| `lib/showHistory.ts` | `useShowHistory` opens the page narrowed to some filters, such as one bag |
| `lib/useCupCosts.ts` | What a cup of each bag really cost, in words |

- **A row and an open brew read the brew's `snapshot…` fields only.** The bag gives the currency and the link to it. The filters use today's names,
  since they pick by id.
- **The list draws only the days near the screen**, with TanStack Virtual. It takes the scroll from the page surface (`usePageSurface`), because
  another page can hold the window's while the pager moves. It keeps the heights it measured for a return to the page, and through a
  change of width it holds the day at the top, or that of the open brew, in place. Only the page that is active may set the window's
  scroll. Don't give a row a height of its own.
- **`useBrews` sorts, which takes long with thousands of brews.** A view that needs them all in any order reads `useAllBrews`, and those of one bag,
  grinder or brewer come from `useBrewsWith`.
- **A taste that was skipped is asked for by the logger's sheet** (`askTaste`), so what follows an answer is in one place.
- A brew opens from History, its bag, grinder and brewer, the Bar's last recipe, a session, and the sheet of what was drunk of it (`DrinkSheet`).
- **A session leads back through deleted shots and shows none of them.** Each shot is compared with the one shown before it.

### The Trash

`components/Trash/Trash.tsx`, a page of Settings, lists what `lib/trash.ts` finds: the rows with a `deletedAt` that every device has anyway. A brew's caffeine
entry is left out there, since it goes and comes back with the brew. Restore is the edit that Undo sends, through `bringBackBrew` and
`bringBackDrink` (`lib/caffeineActions.ts`). A brew needs its bag for that, which is always there unless it is still on its way to a new device:
the server removes the deleted brews of a bag or brewer with it. `useTrashedWith` (`lib/brews.ts`) counts those for the question before.

## Tests

`brewWrites.test.ts` has the data model's worked example and random writes in random order. `brews.integration.test.ts` covers repeats,
races, late writes, refusals, other bars and other members. `brews.test.ts` covers what the device sends, and
`e2e/brews-sync.spec.ts` that both agree: offline, with lost answers, from two devices and after a refusal.

`e2e/history.spec.ts` checks History: a brew after everything it names was renamed, a session, Delete and Undo offline against the server's rows, the
filters, and 3,000 brews with a fold. `e2e/trash.spec.ts` brings everything back offline and compares the server's rows with those before the delete. `historyView.test.ts` and `sessionText.test.ts` have the filters and the words.
