# Brews and caffeine: where the code is

Brew logs, what each takes from the cellar, and everything a user drank. Fields and what each write does are in
[the data model](../data-model.md#brew), and the rules are in [brews.md](../rules/brews.md). The caffeine page has [its own map](caffeine.md), and
[the Bar](bar.md) shows the last and the next brew of each bag, and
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
| `brews.ts` | `useBrews`, `useBrew`, `logBrew`, `updateBrew`, `deleteBrew` and `restoreBrew` |
| `caffeine.ts` | `useCaffeineEntries`, and what adds, changes, deletes and restores a drink. `updateCaffeineEntry` sets the servings of a brew |
| `brewRefs.ts` | The device's half of the server's `brewRefs.ts`, and `hasBrews`, which tells a screen when to offer Archive instead of Delete. Used by the deletes in `bags.ts`, `brewers.ts` and `grinders.ts` |
| `synced/brewLogs.ts`, `synced/caffeineEntries.ts` | The collections |

A brew is one request. Its bag, portion and entry are changed inside `predict`, and the change waits until the `txid` of the answer
has streamed in each of those collections. The row on the device has `servings` until then, which is how the create request gets it.

## Tests

`brewWrites.test.ts` has the data model's worked example and random writes in random order. `brews.integration.test.ts` covers repeats,
races, late writes, refusals, other bars and other members. `brews.test.ts` covers what the device sends, and
`e2e/brews-sync.spec.ts` that both agree: offline, with lost answers, from two devices and after a refusal.
