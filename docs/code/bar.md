# The Bar: where the code is

The home page, what the next brew starts from, and the caffeine chip. What it shows: [spec](../spec.md#bar). What a brew starts from:
[algorithms.md](../algorithms.md#cloning-a-brew). Rules: [web-ui.md](../rules/web-ui.md). Paths are in `apps/web/src`.

Start in `routes/_app/-pages/BarPage.tsx`. It draws what `barView` returns and adds nothing to it.

| File | Has |
| --- | --- |
| `lib/useBrewHistory.ts` | Every bag, brewer, grinder and brew, joined once into the engine's `brewHistory`. The Bar and `/brew` both read it |
| `lib/barView.ts` | The page as data: open, frozen and resting bags, and for each brewer its last and next brew |
| `lib/barOrder.ts` | The order of the bags, the brewer for a bag (`brewerFor`), and what the dock's Brew starts with (`brewToStart`) |
| `lib/brewPage.ts`, `lib/startBrew.ts` | `useOpenBrew` opens the logger for a bag and brewer, or goes back to the brew whose timer runs. `useStartBrew` is the dock's Brew and `B`, and goes on with an unsaved brew |
| `lib/brewText.ts` | A recipe in one line, and what to know before the next brew |
| `components/BarCard` | `BarCard`, `BarLine` for Guided, and `BrewerRow.tsx` with the button that brews. Its last recipe opens [that brew](brews.md#history-and-an-open-brew) |
| `components/BrewerPicker`, `FrozenBags`, `RestingBags`, `SetupSteps` | The other parts of the page |
| `components/CaffeineChip` | Today's caffeine. The sheet behind its + is `CaffeineQuickAdd` ([caffeine.md](caffeine.md)) |
| `lib/setupSkipped.ts` | The setup steps an account skipped on this device |
| `lib/undoToast.ts` | A toast with Undo |

## What depends on what

- **The page and the logger fill in a brew with the same `nextBrew`**, so that what a card says is what Brew opens. The address has only ids: the
  logger works it out again from the rows, and a reload or another device gives the same.
- **`brewHistory` is made again when a row changes**, and once a minute with the ages. It sorts and groups at once, which takes some milliseconds for
  thousands of brews. It works out the age of each brew only for a prediction, and once for each grinder and archetype. Ask one history many times; don't make one for each card.
- **`isAwaited` of `useBrewHistory` holds the page back** until there are bags and brewers, or the server says there are none. What a bar may have none of, such as
  grinders or brews, gets half a second.
- **One timer, one draft, one brew.** `useOpenBrew` puts an unsaved brew away for another one, with its paused timer and with Undo ([brew-logger.md](brew-logger.md)).
- `lib/brewPage.ts` is loaded before sign-in, by the page transitions. What reads synced rows is in `startBrew.ts` for that reason.
- A bag whose counter is empty while some is frozen has the status `frozen`, so an empty card has nothing to thaw.

The tests of the page and its parts draw the whole page, with a bar in memory from `test/barRows.tsx`. `e2e/bar.spec.ts` checks that it leads to the right brew, and that one
open bag needs no scrolling at any size of `e2e/devices.ts`.
