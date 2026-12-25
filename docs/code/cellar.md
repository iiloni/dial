# Gear and the cellar: where the code is

Grinders and their Burr & Zero Log, brewers, coffees, bags and frozen portions. Fields and what each write does are in
[the data model](../data-model.md#grinder), and the rules are in [cellar.md](../rules/cellar.md).

## Shared

Paths are in `packages/shared/src`.

| File | Has |
| --- | --- |
| `grinders.ts`, `brewers.ts`, `coffees.ts`, `bags.ts`, `freezeIntervals.ts` | The row as a device has it, and what a create and an update may send |
| `fields.ts`, `text.ts` | The kinds of value they are made of: decimals, dates, instants, texts and lists. `updateSchemaOf` makes every update schema |
| `weights.ts` | What a freeze, a thaw and their undo move, and `bagStatus` |

`defaultGrinder` and `defaultBrewer` pick what a new brew starts with: the marked one, else the oldest, and never an archived one.

Start in `weights.ts`. `bagAfter` is the base of the rest: the bag's weight and `status` after some grams left or reached the counter
or the freezer. A brew uses it with `takeWeight`, which says how much a balance can really give.

## On the server

Paths are in `apps/server/src`.

| File | Has |
| --- | --- |
| `lib/writes.ts` | What the write routes share: `runWrite` for the transaction and its `txid`, `refuse` for a 404 or 409, and limits on instants |
| `lib/cellar.ts` | Every write to a bag or a portion, each under `lockBag` |
| `routes/bags.ts`, `routes/freezeIntervals.ts` | The routes in front of it |
| `routes/coffees.ts`, `grinders.ts`, `brewers.ts`, `burrZeroEvents.ts` | These write their one table themselves. A new default is set under `lockBar`, which takes the mark from the others |
| `lib/brewRefs.ts` | What deleting any of these does to [brews](brews.md) |
| `db/demo.ts` | Gear and a cellar with a bag in every state, for `./scripts/dev.sh seed`. Its brews are in `db/demoBrews.ts` |

`routes/gear.integration.test.ts` and `routes/cellar.integration.test.ts` cover repeats, races, late writes and other bars.

## On the web

Paths are in `apps/web/src/lib`.

| File | Has |
| --- | --- |
| `grinders.ts` | Grinders and the Burr & Zero Log: hooks to read them, and what adds, changes and deletes them |
| `brewers.ts`, `coffees.ts` | The same for one collection each |
| `bags.ts` | Bags and portions: `freezeBag`, `thawPortion`, `refreezePortion` and the edits. The device's half of `lib/cellar.ts` |
| `synced/*.ts` | The collections. `synced/freezeIntervals.ts` also keeps `asked`, below |
| `flags.ts` | `archived` and `finished` in a request, `archivedAt` and `finishedAt` in a row |
| `newRow.ts` | What an operation that adds a row is given, and its times until the server's arrive |

A freeze or a thaw of a part sends what was asked for, never what it came to: a device that is behind would otherwise send a weight
the bag no longer has. The row on the device shows what it came to there, and `asked` on that row keeps the request. The server's
row has no `asked`.

### The Beans tab, bags and coffees

Start in `components/Beans/Beans.tsx` for the list and `components/CellarSheets/CellarSheets.tsx` for everything that is filled in or
asked. The gear has no screens yet.

| File | Has |
| --- | --- |
| `lib/useCellar.ts`, `lib/bagFacts.ts` | Every bag with what follows from its rows: its age, its badge and what is frozen (`BagFacts`). Read bags here on any page |
| `lib/cellarView.ts`, `lib/cellarFilters.ts`, `lib/searchText.ts` | The order of the list, its filters and its search. The filters stay on the device for each account |
| `lib/bagActions.ts` | What one tap does, with its toast and Undo: open, adjust, freeze, thaw, finish, add, archive. Reopen has no Undo |
| `lib/cellarSheets.ts`, `components/CellarSheets` | `openCellarSheet({ kind, … })` opens a form or a question from any page. The shell draws it once, so a fold keeps what is typed |
| `components/BagForm`, `components/CoffeeForm` | The forms. A `…Draft.ts` beside each turns a row into a draft, and a draft into only what was changed |
| `lib/useDraft.ts` | A form's draft. Closing a changed form does not ask: a toast has Undo, which opens it again as it was |
| `components/BagView`, `components/CoffeeView` | The open views |
| `components/BagRow`, `components/WeightBar` | A bag in a list, its `FreshnessBadge`, and its weight in words and as a bar |
| `lib/undoToast.ts` | The toast with Undo that `bagActions` and the other actions show |
| `lib/cellarText.ts`, `lib/money.ts` | The names of values, weights, dates and prices in words |

- **Undo looks at the rows as they are by then.** A weight is taken back by its difference, and a freeze that was thawed since stays
  thawed. Undoing the thaw of a part leaves two portions, since portions are never merged: the beans and their age are right.
- **A price is in the currency of Settings**, and one that is there already keeps its own.

A bag with brews can't be deleted, and `BagView` says so (`hasBrews`). What else needs brews is not here yet, and goes here:

| What | Where |
| --- | --- |
| A bag's brews, and its real cost per cup (`docs/algorithms.md`) | `BagView`, after `Portions` and in the rows of Details |
| A coffee's drift | `CoffeeView`, after its bags |

`e2e/cellar.spec.ts` adds and uses a bag offline as someone would, and `cellar.test.ts` covers what each operation sends and predicts, and `e2e/cellar-sync.spec.ts` that the server agrees: offline, with
lost answers, and from two devices.
