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

Paths are in `apps/web/src/lib`. There are no screens yet.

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

`cellar.test.ts` covers what each operation sends and predicts, and `e2e/cellar-sync.spec.ts` that the server agrees: offline, with
lost answers, and from two devices.
