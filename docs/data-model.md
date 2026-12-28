# Data model

Status: accepted (2026-12-25).

This states the tables, who assigns each value and what the server does with each write.
Product behavior is in [spec.md](spec.md) and the calculations are in [algorithms.md](algorithms.md).
Items marked **(default)** were not decided by the owner and can change without a new decision.
Field names are in the API's camel case; columns are snake case.

## Rules for every table

- Ids are UUIDv7 made on the device, except where a table says otherwise.
- Every product row carries a `barId`, and queries and shapes filter on membership of it
  ([ADR 0002](decisions/0002-bar-tenancy.md)). The server sets it from the user's bar. A client never
  sends it.
- `userSettings` and `caffeineEntries` also belong to one user, and their shapes filter on `userId`.
- Tables whose ids devices make are keyed by `barId` and `id` together, so an id in another bar
  answers as if it did not exist, also to a create. References are foreign keys on both columns.
- **Who sets it** is *Client* (the value in the write is stored), *Server* (set when the write is
  applied) or *Fixed* (set at creation and never changed). *Optional* means nullable, with null the
  default.
- An update carries only the fields it changed, and they apply in the order they reach the server:
  last write wins per field. Fields marked as **one field** are always sent and stored together.
- `createdAt` and `updatedAt` are the server's, on every table, and are not repeated below.
- A field that is not in the create or update schema is refused with 400, as is an empty update.

### Values

- **Instants** are ISO 8601 in UTC with milliseconds. One that says when something happened
  (`brewedAt`, `consumedAt`, `frozenAt`, `thawedAt`, `occurredAt`) is stored as at most the server's
  clock and is never before 2000-01-01.
- **Dates** are `YYYY-MM-DD` from 2000-01-01 to 2999-12-31, read in the bar's time zone.
- **Decimals** are `double precision` columns and JSON numbers, not `numeric`, which reaches the device
  as text. The shared schema rounds each to the decimals its table names, with
  [`roundTo`](algorithms.md#rounding).
- **Text** is trimmed. An empty optional text is stored as null. Lengths count characters.
- **Lists of text** drop empty items and repeats that differ only in case.

### Answers

**An edit always changes a synced column and answers its real `txid`**, also when every value is the same as
before. **`{ txid: null }` is only for a create that adds nothing and a delete that finds nothing.** Setting or
clearing `deletedAt` or `archivedAt` is an edit.

This is stricter than Bounce, which also allows null for an unchanged edit. When the answer to an edit is lost,
the device sends it again. If that were answered with null, the device would keep nothing, show the old text
after an offline restart, and could then save over the newer text. A `txid` that never streams is no better: the
device waits for it, and can show an old value over a newer one.

**A null comes with an `appliedTxid` when the server has what was asked for**, as when the first answer was lost. The device
then keeps the change until it streams ([sync.md](sync.md#lost-answers)).

| Case | Answer |
| --- | --- |
| A write that was applied | `{ txid }`, from inside the transaction |
| An edit that sets what the row already has | Gives `updatedAt` a value that differs from the stored one, and answers `{ txid }` |
| A create whose id exists in the bar | `{ txid: null, appliedTxid }`, changing nothing: the last transaction that wrote that row (its `xmin`) |
| A create that has nothing to [freeze or split off](#frozen-portion), or whose id is another member's drink | `{ txid: null }`, changing nothing |
| A delete that finds nothing | `{ txid: null, appliedTxid }`: a transaction later than the delete, its own |
| An edit of a row that is gone | 404 |
| A create naming a bag, coffee, brewer or grinder it cannot do without, and that is gone | 404 |
| A delete of a row that is still in use | 409 |

The outbox drops a 404 or 409 with a notice and undoes the change on the device.

**`updatedAt` must differ from the stored value every time a row is touched**, also when two writes fall in the
same millisecond. Electric doesn't stream an update that changes nothing when the shape has a plain `user_id`
filter, as `userSettings` and `caffeineEntries` do. That it may do so for other shapes is nothing to rely on.

**Every edit route has a test that sends the same edit twice** and checks that the second `txid` streams too.

**Rows a write changes besides its own.** One transaction changes them all, so one `txid` covers them,
and the device waits for it in every collection its `write()` changed. For that to work the server
touches `updatedAt` on every row listed under "also changes", even when the values come out the same,
and the device changes exactly those rows optimistically, with the shared helpers.

A change that belongs to another row's write sends no request of its own. The device makes it inside `predict`, which
`write()` passes to its callback, right after the change that is sent ([sync.md](sync.md#predicted-rows)). A row is either changed
or predicted in one write, never both. An edit a person makes, such as Adjust Weight, is an ordinary change. Once the
server has taken the write, its predicted rows are kept as taken under the same `txid`, whichever
collection they are in.

### Synced tables

`bars`, `userSettings`, `grinders`, `burrZeroEvents`, `brewers`, `coffees`, `bags`, `freezeIntervals`,
`brewLogs` and `caffeineEntries`: ten, each with an explicit column list that includes its keys and
`updated_at`. Auth, session and invite tables are Throw's and are not described here.

| Collection | Route | Methods |
| --- | --- | --- |
| `bars` | `/api/bar` | PATCH |
| `userSettings` | `/api/user-settings` | PATCH |
| `grinders` | `/api/grinders` | POST, PATCH, DELETE |
| `burrZeroEvents` | `/api/burr-zero-events` | POST, PATCH, DELETE |
| `brewers` | `/api/brewers` | POST, PATCH, DELETE |
| `coffees` | `/api/coffees` | POST, PATCH, DELETE |
| `bags` | `/api/bags` | POST, PATCH, DELETE |
| `freezeIntervals` | `/api/freeze-intervals` | POST, PATCH, DELETE |
| `brewLogs` | `/api/brews` | POST, PATCH |
| `caffeineEntries` | `/api/caffeine-entries` | POST, PATCH |

PATCH and DELETE name the row in the path (`/api/bags/:id`), except for the first two.

## Bar

| Field | Who sets it | Notes |
| --- | --- | --- |
| `id` | Server, fixed | |
| `timeZone` | Client | IANA name. The device's at signup (`X-Dial-Time-Zone`), or UTC when it names none the server knows, then editable. |

`barMembers` has `barId`, `userId` and `createdAt`, keyed by bar and user. It is not synced.

- Signup creates the account, its bar and its membership in one transaction.
- In the first version every account has exactly one bar and every bar one member.
- Deleting an account deletes its bar with everything in it. The only admin cannot delete theirs.
- Changing `timeZone` rewrites nothing. Ages, days since opening and the caffeine day are computed in the
  new zone from then on; brew snapshots stay as they were.

## User settings

One row per user, keyed by `userId`. It belongs to no bar and is deleted with its user. As in Bounce,
the first write makes it, with the defaults for the fields it does not send; until then a device reads
the defaults, and a device that has no row sends only the fields it set otherwise. The server always
upserts, so an answer always has a `txid`.

| Field | Type and limits | Default | Notes |
| --- | --- | --- | --- |
| `mode` | `guided`, `streamlined` or null | null | Null means not chosen yet, which shows the first-run question. A client can't set it back to null. |
| `tempUnit` | `c` or `f` | `c` | Display only. Temperatures are stored in °C. |
| `currency` | ISO 4217 code, 3 capitals | `USD` | What a new bag starts with. |
| `caffeineDailyLimitMg` | Whole, 0 to 2000 | 400 | |
| `caffeineHalfLifeHours` | 1 to 24, 1 decimal | 5 | |
| `bedtime` | `HH:MM` | `22:30` **(default)** | Read in the bar's zone. |
| `bedtimeCutoffMg` | Whole, 0 to 1000 | 50 | |
| `caffeinePresets` | Null, or 0 to 12 of `{ id, label, caffeineMg }` | null | Null uses the [built-in list](#caffeine-presets). `id` is 1 to 40 characters and unique in the list, `label` 1 to 60, `caffeineMg` whole, 0 to 2000. The list is one field, in display order. |
| `sound` | Boolean | true | |

All are *Client*. Theme, haptics, filters and the open tab belong to the device and are not stored here.

## Grinder

| Field | Who sets it | Type and limits | Default |
| --- | --- | --- | --- |
| `id` | Client, fixed | | |
| `name` | Client | 1 to 100 | Required |
| `brand`, `model` | Client | Optional, up to 100 each | null |
| `burrNote` | Client | Optional, up to 200 | null |
| `scaleMin` | Client | 0 to 9999, 2 decimals | Required; the form starts at 0 |
| `scaleMax` | Client | Above `scaleMin`, to 9999, 2 decimals | Required; the form starts at 40 |
| `scaleStep` | Client | 0.01 to `scaleMax - scaleMin`, 2 decimals | Required; the form starts at 1 |
| `scaleDirection` | Client | `lower_is_finer` or `higher_is_finer` | `lower_is_finer` |
| `defaultSlowFed` | Client | Boolean | false |
| `isDefault` | Client | Boolean | false |
| `archivedAt` | Server | Set by `archived: true`, cleared by `archived: false` | null |

- The four `scale…` fields are one field, so two devices' edits never combine into an invalid scale.
- Changing the scale rewrites no brew. Controls keep a setting within the scale; the server takes any
  `grindSetting` within its own limits, because a scale can be corrected later.
- Setting `isDefault` to true also changes the bar's other grinders that had it, to false. **The default
  grinder** is the one marked that is not archived, else the oldest that is not archived, else none.
- Archiving hides a grinder from pickers and keeps its history. It is offered whenever a brew uses the
  grinder; Delete only when none does.
- Delete answers 409 while a brew that is not deleted uses it. Otherwise it removes the grinder with its
  Burr & Zero Log and clears `grinderId` on deleted brews, which are also changed.

## Burr & Zero Log

`burrZeroEvents`. A row is one event in a grinder's history.

| Field | Who sets it | Type and limits | Default |
| --- | --- | --- | --- |
| `id`, `grinderId` | Client, fixed | | |
| `eventType` | Client, fixed | `swap_burrs` or `adjust_zero` | |
| `occurredAt` | Client | Instant | Now |
| `zeroOffsetDelta` | Client | `adjust_zero` only: optional, -9999 to 9999, 2 decimals | null |
| `burrLabel` | Client | `swap_burrs` only: optional, up to 100 | null |
| `note` | Client | Optional, up to 500 | null |

- `zeroOffsetDelta` is **how much higher the same grind reads after the adjustment**: if what was 10 now
  reads 11.5, it is `1.5`. Null records that the zero moved without saying by how much, and shifts
  nothing.
- A value in a field of the other type answers 400, and a check constraint enforces it.
- Deleting an event removes the row. No event ever changes a brew: readings are translated when read
  ([stitching](algorithms.md#burr-baselines-and-zero-offsets)).
- An event under a grinder that is gone answers 404.

## Brewer

| Field | Who sets it | Type and limits | Default |
| --- | --- | --- | --- |
| `id` | Client, fixed | | |
| `name` | Client | 1 to 100 | Required |
| `archetype` | Client, fixed | `espresso`, `pour_over`, `immersion`, `stovetop` or `custom` | Required |
| `defaultBasketGrams` | Client | Optional, 1 to 200, 1 decimal | null |
| `defaultWaterTempC` | Client | Optional, 0 to 100, 1 decimal | null |
| `defaultTargetRatio` | Client | Optional, 0.5 to 50, 2 decimals: grams of yield (espresso) or water per gram of coffee | null |
| `extractionFactorOverride` | Client | Optional, 0.1 to 1, 2 decimals | null: the [archetype's](algorithms.md#caffeine) |
| `isDefaultForArchetype` | Client | Boolean | false |
| `archivedAt` | Server | As for a grinder | null |

- `archetype` can't change, because it decides what a brewer's past brews mean.
- `isDefaultForArchetype` works as a grinder's `isDefault`, among the bar's brewers of one archetype.
- Delete works as for a grinder, except that a deleted brew can't be kept without its brewer: they are
  [removed for good](#what-each-write-does) with it.

## Coffee

What was bought, apart from any one bag of it.

| Field | Who sets it | Type and limits | Default |
| --- | --- | --- | --- |
| `id` | Client, fixed | | |
| `name` | Client | 1 to 200 | Required |
| `roaster` | Client | Optional, up to 100 | null |
| `origins`, `varietals` | Client | Lists, up to 10 of 1 to 80 characters | `[]` |
| `process` | Client | Optional: `washed`, `natural`, `honey`, `anaerobic`, `wet_hulled` or `other` | null, not known |
| `processNote` | Client | Optional, up to 200 | null |
| `roastLevel` | Client | Optional: `light`, `medium_light`, `medium`, `medium_dark` or `dark` | null, not known |
| `caffeineClass` | Client | `arabica`, `robusta`, `half_caf`, `decaf` or `custom` | `arabica` |
| `customCaffeineFraction` | Client | 0 to 0.1, 4 decimals. Required for `custom`, null otherwise | null |
| `tastingNotes` | Client | List, up to 20 of 1 to 40 characters. Plain text, never colored | `[]` |
| `peakStartDays`, `peakEndDays` | Client | Both or neither: whole, 0 to 365, start below end | null: the [roast level's](algorithms.md#freshness) |
| `notes` | Client | Optional, up to 5000, plain text | null |
| `archivedAt` | Server | As for a grinder | null |

- `caffeineClass` and `customCaffeineFraction` are one field, and so are the two `peak…` fields.
- Delete answers 409 while the coffee has any bag. Archiving hides it from pickers; its bags stay.
- An edit changes no brew: they keep the names and caffeine they were logged with.

## Bag

One physical bag of a coffee. Its beans are in two kinds of place: **the counter**, which is everything
out of the freezer, and any number of **frozen portions** ([below](#frozen-portion)).

| Field | Who sets it | Type and limits | Default |
| --- | --- | --- | --- |
| `id`, `coffeeId` | Client, fixed | | |
| `roastDate` | Client | Optional date | null, an undated bag |
| `purchaseDate` | Client | Optional date | null |
| `openedDate` | Client or server | Optional date. The server sets it when a brew opens the bag | null, not opened |
| `initialWeightGrams` | Client | 1 to 50000, 1 decimal | Required; the form starts at 250 |
| `remainingWeightGrams` | Client or server | 0 to 50000, 1 decimal. **Only what is on the counter** | `initialWeightGrams` |
| `priceCents` | Client | Optional, whole, 0 to 100000000, in the currency's minor unit | null |
| `currency` | Client | ISO 4217 code | Required; the form starts at the user's setting |
| `status` | Server | `resting`, `active`, `frozen` or `finished` | See below |
| `finishedAt` | Server | Set by `finished: true`, cleared by `finished: false` | null |
| `notes` | Client | Optional, up to 5000, plain text | null |

`priceCents` and `currency` are one field.

**`status` is always derived**, by `bagStatus()` in `packages/shared`, and stored so it can be filtered.
Every write to a bag, its portions or its brews works it out again. The first that applies:

1. `finished`: `finishedAt` is set.
2. `frozen`: nothing is on the counter, and the open portions hold more than 0 g.
3. `active`: `openedDate` is set.
4. `resting`: the bag has not been opened.

A client never sends `status`. It opens a bag by setting `openedDate`, and finishes or reopens it with
`finished`. `resting` here means unopened. The freshness badge has a Resting phase of its own, which is
about age.

**Writes**

- Adjust Weight sets `remainingWeightGrams` to what the scale says: an absolute value, not a difference.
- Editing `initialWeightGrams` does not change the counter. The form sends both when no beans have been
  used (the two are equal), so correcting a typo works.
- Finish Bag changes no weight and closes no portion, so reopening restores the bag exactly.
- An empty counter never finishes a bag. The app offers it.
- Delete answers 409 while a brew that is not deleted uses the bag. Otherwise it removes the bag, its
  portions and, [for good](#what-each-write-does), its deleted brews.

## Frozen portion

`freezeIntervals`: beans from one bag that went into the freezer together. A bag can have several, and
freezing the whole bag is one portion that holds everything.

| Field | Who sets it | Type and limits | Default |
| --- | --- | --- | --- |
| `id`, `bagId` | Client, fixed | | |
| `frozenAt` | Client | Instant | Now |
| `thawedAt` | Client | Optional instant, not before `frozenAt` | null, still frozen |
| `weightGrams` | Server | 0 to 50000, 1 decimal | See Freeze |
| `thawShare` | Server | Optional, 0 to 1, 4 decimals | null while frozen |
| `note` | Client | Optional, up to 500 | null |

- A portion is **open** while `thawedAt` is null. `weightGrams` is what it holds: brews ground from it
  take from it, and once thawed it says how much was thawed.
- `thawShare` is the part of the counter that the portion made up once it was added back. The bag's age
  is computed from it ([effective age](algorithms.md#effective-bean-age)).
- An open portion of 0 g is not shown and counts for nothing. It stays, so that undoing the brew that
  emptied it has a place to put the beans back.
- `thawedAt` and `frozenAt` are one field. An edit that corrects both dates of a thawed portion moves no
  weight and keeps `thawShare`.

**Writes.** Each locks the bag, then works with the weights the server has, and also changes the bag:
its `remainingWeightGrams` and `status`. All weights are rounded to 1 decimal.

| Write | Request | What it does |
| --- | --- | --- |
| Freeze | POST `{ id, bagId, frozenAt, weightGrams?, note? }` | Takes `weightGrams`, or everything when it is left out, but never more than the counter holds. The counter goes down by it and the portion holds it. With nothing on the counter it makes no row and answers `{ txid: null }`. |
| Thaw all | PATCH `{ frozenAt, thawedAt }` with an instant, on an open portion | `thawShare` = `weightGrams / (weightGrams + counter)`, or 1 when both are 0. Then the counter goes up by `weightGrams`. |
| Thaw some | POST `{ id, splitFrom, thawedAt, weightGrams }` | Splits an open portion. The new row takes `weightGrams`, but never more than the portion holds, with its `bagId`, `frozenAt` and `note`, and is thawed as above. The first portion goes down by it, stays open, and is also changed. When the first portion is thawed, empty or gone there is nothing to split: `{ txid: null }`. A `thawedAt` before its `frozenAt` is stored as that. |
| Undo a thaw | PATCH `{ frozenAt, thawedAt: null }`, on a thawed portion | `weightGrams` becomes the smaller of itself and the counter, which goes down by it. `thawShare` is null again. |
| Undo a freeze | DELETE | An open portion's `weightGrams` goes back on the counter. A thawed one moves no weight. The row is removed, and `freezeIntervalId` becomes null on the brews that named it, which are also changed. |

A device that thaws a portion which another has already thawed only corrects its `thawedAt`: the beans are
on the counter once. A requested `weightGrams` is at least 0.1. An edit of the `note` alone moves nothing and still
touches the bag.

The functions in `packages/shared/src/weights.ts` do this arithmetic for the device and the server, and brews take
their weight with them too.

## Brew

`brewLogs`. A brew is a fact, so it is never merged with another.

| Field | Who sets it | Type and limits | Default |
| --- | --- | --- | --- |
| `id` | Client, fixed | | |
| `loggedBy` | Server, fixed | The user | Null once that account is gone |
| `brewedAt` | Client | Instant: when the brew was done | When the timer was last paused, or Now without it |
| `bagId` | Client | | Required |
| `coffeeId` | Server | The bag's | |
| `grinderId` | Client | Optional: none for pre-ground coffee | null |
| `brewerId` | Client | | Required |
| `archetype` | Server | The brewer's | |
| `previousBrewId` | Client, fixed | Optional: the brew this one was cloned from | null |
| `groundFrozen` | Client | Boolean: ground straight from the freezer | false |
| `freezeIntervalId` | Client | Optional: the portion it came from. Only with `groundFrozen` | null |
| `deductedGrams` | Server | What the brew really took from the bag, 1 decimal | |
| `temperatureMode` | Client | `hot` or `iced` | `hot` |
| `drinkStyle` | Client | `straight_espresso`, `americano`, `cortado`, `flat_white`, `cappuccino`, `latte`, `filter_black`, `cold_brew` or `custom` | By archetype ([spec](spec.md#drink-style)) |
| `drinkStyleCustom` | Client | Optional, up to 60. Only with `custom` | null |
| `doseGrams` | Client | 0.1 to 1000, 1 decimal | Required |
| `grindSetting` | Client | Optional, -9999 to 9999, 2 decimals | null |
| `slowFed` | Client | Boolean | false |
| `waterTempC` | Client | Optional, 0 to 100, 1 decimal | null |
| `yieldGrams` | Client | Optional, 0 to 5000, 1 decimal: liquid in the cup | null |
| `waterWeightGrams` | Client | Optional, 0 to 10000, 1 decimal | null |
| `iceWeightGrams` | Client | Optional, 0 to 5000, 1 decimal | null |
| `dilutionWaterGrams` | Client | Optional, 0 to 10000, 1 decimal | null |
| `preInfusionSeconds` | Client | Optional, 0 to 600, 1 decimal | null |
| `brewTimeSeconds` | Client | Optional, 0 to 259200 (72 h), 1 decimal: the whole time, with pre-infusion | null |
| `steepTimeSeconds` | Client | Optional, 0 to 259200 (72 h), 1 decimal: until release | null |
| `pressureNote` | Client | Optional, up to 200 | null |
| `extractionParams` | Client | Optional: a list of up to 20 `{ name, value }`, names up to 40 and values up to 200 characters | null |
| `tasteBucket` | Client | Optional: `sour`, `balanced`, `bitter`, `both_sour_bitter`, `watery` or `syrupy` | null |
| `rating` | Client | Optional, whole, 1 to 5 | null |
| `notes` | Client | Optional, up to 2000, plain text | null |
| `guidedStep` | Client | Optional, 1 to 4: the step it was pulled at. Espresso only | null |
| `guidedRecommendation` | Client | Optional [JSON](algorithms.md#the-recommendation) | null |
| `guidedAccepted` | Client | Optional boolean. Null is not answered | null |
| `snapshot…` | Server | [Below](#snapshots) | |
| `deletedAt` | Server | Set by `deleted: true`, cleared by `deleted: false` | null |

- One field each: `groundFrozen` with `freezeIntervalId`, and `drinkStyle` with `drinkStyleCustom`.
- The server does not check that a field suits the archetype. The logger shows the ones that do, and one
  that is hidden keeps its value.
- `extractionParams` is for the Custom archetype, as pairs the user names (Bloom, 45 s), in the user's order.
  The list is one field.
- Changing `tasteBucket` without sending `guidedRecommendation` clears it and `guidedAccepted`, which were
  about the old taste. The app always sends the three together, so that one that stays the same is not cleared.
- A create without `drinkStyle` gets the first of the brewer's archetype.
- A create or edit that names a grinder, portion or previous brew the bar does not have stores null for it.
  Losing the reference is better than losing the brew. A bag or brewer that is gone answers 404.
- A portion of another bag, or a `freezeIntervalId` without `groundFrozen`, answers 400. An edit of `bagId` that
  leaves the frozen field out clears `freezeIntervalId` rather than failing.

### Which balance a brew takes from

`brewSource()` in `packages/shared` picks it, on the device and the server:

- **The portion**, when `freezeIntervalId` names one that is open.
- **The counter** otherwise. That covers a room-temperature brew, a `groundFrozen` one from beans nobody
  tracked as frozen, and one whose portion has been thawed since, whose beans are on the counter now.

`deductedGrams` is the smaller of `doseGrams` and what that balance holds, and the balance goes down by it.
So no balance falls below 0, and undoing a brew gives back what it took rather than its whole dose. It never
takes the shortfall from the other balance.

### What each write does

Every write locks the bar, then the bag, its portions, the brew and its caffeine entry, in that order; two bags are
locked in the order of their ids. Deleting a bag, portion, brewer or grinder locks the bar first too, so that no brew
is logged with it meanwhile. **The bag, and the portion the brew names, before and after the write, are always
changed**, even when their weights are not: a device that has not heard of a thaw yet takes from the portion what the
server takes from the counter, and waits for both rows.

| Write | The brew | Also changes |
| --- | --- | --- |
| **Log** (POST) | Stored, with `deductedGrams` and its snapshots. A brew whose id a drink from outside has answers 409. | The portion. The bag: its weight when the counter is the source, `openedDate` when null (the date of `brewedAt` in the bar's zone), and `status`. A new caffeine entry. |
| **Edit** (PATCH) | The sent fields. If `doseGrams`, `bagId` or the frozen field is among them, `deductedGrams` is first given back to its source and then taken again. `bagId` takes `coffeeId` again and opens the new bag as Log does; `brewerId` takes `archetype` again. Snapshots as [below](#snapshots). | The portions and bags it came from, and those it comes from now. The caffeine entry's `caffeineMg`, `consumedAt` and `label`. |
| **Delete** (PATCH `deleted: true`) | `deletedAt` is set, and `deductedGrams` is given back and becomes 0. | The portion, the bag, and the entry's `deletedAt`. |
| **Restore** (PATCH `deleted: false`) | `deletedAt` is cleared and the dose is taken again. Snapshots stay, but for a `snapshotDaysSinceOpened` of null, which is taken now. | The same three. The bag is opened as Log does. |

- Giving back uses the source as it is at that moment, so a brew from a portion that was thawed since goes
  back on the counter.
- Deleting a deleted brew, or restoring one that is not deleted, moves no weight and touches the same rows.
- Editing a deleted brew stores the fields, moves no weight and opens no bag: `deductedGrams` stays 0 until it is
  restored.
- Undoing a brew does not close a bag that it opened.
- A weight typed in by hand is not remembered. Deleting a brew from before an Adjust Weight still gives its
  beans back, and Adjust Weight corrects that in one tap.
- The app deletes with `deleted: true` and offers Undo, and later Restore in the [Trash](spec.md#trash). Nothing removes old
  deleted rows. No route removes a brew for good; only deleting its
  bag, brewer or account does. That first sets `previousBrewId` to null on the brews that name it, which are also
  changed, and removes its caffeine entry.
- Another brew's `previousBrewId` may name a deleted brew. Readers skip it and follow its own.

**Worked example.** A 250 g bag, opened. "Frozen" is one open portion.

| Write | Counter | Frozen | `deductedGrams` | `status` |
| --- | --- | --- | --- | --- |
| Log A, 18 g from the counter | 232 | 0 | A 18 | `active` |
| Freeze 100 g | 132 | 100 | | `active` |
| Log B, 18 g ground from frozen | 132 | 82 | B 18 | `active` |
| Edit B's dose to 20 g | 132 | 80 | B 20 | `active` |
| Thaw 30 g of the portion: `thawShare` 30 / 162 = 0.1852 | 162 | 50 | | `active` |
| Adjust Weight to 10 g | 10 | 50 | | `active` |
| Log C, 18 g from the counter | 0 | 50 | C 10 | `frozen` |
| Delete C | 10 | 50 | C 0 | `active` |
| Delete B | 10 | 70 | B 0 | `active` |
| Thaw the rest: `thawShare` 70 / 80 = 0.875 | 80 | 0 | | `active` |
| Restore B: its portion is thawed, so it takes from the counter | 60 | 0 | B 20 | `active` |

### Snapshots

What a brew was made with, kept so that history still reads right when gear or bags are edited or archived.
No write to another row ever changes them. The server takes them from its own rows when the brew is logged,
and takes a part again only when an edit of the brew itself changes what that part is about.

| Field | Value | Taken again when an edit sends |
| --- | --- | --- |
| `snapshotCoffeeName`, `snapshotRoaster` | The coffee's; the roaster can be null | `bagId` |
| `snapshotGrinderName` | The grinder's, or null | `grinderId` |
| `snapshotBrewerName` | The brewer's | `brewerId` |
| `snapshotEffectiveAgeDays` | [Effective age](algorithms.md#effective-bean-age) of the source at `brewedAt`, 2 decimals; null for an undated bag | `bagId`, `brewedAt`, the frozen field |
| `snapshotDaysSinceOpened` | [Days since opened](algorithms.md#days-since-opened) at `brewedAt`, after the brew has opened the bag; whole | `bagId`, `brewedAt` |
| `snapshotCostCents` | [Cost](algorithms.md#cost) of the dose, whole; null without a price | `bagId`, `doseGrams` |
| `snapshotEstimatedCaffeineMg` | [Estimate](algorithms.md#caffeine) for the whole brew, whole | `bagId`, `brewerId`, `doseGrams` |

History and brew details show snapshots. The drift chart and the predictor compute the age from the bag as it
is now, so correcting a roast date repairs them, while the snapshot goes on saying what was believed that day.

## Caffeine entry

One thing a user drank: a brew, or something from outside.

| Field | Who sets it | Type and limits | Default |
| --- | --- | --- | --- |
| `id` | Client, fixed; for a brew the server | **A brew's entry has the brew's id**, so both sides know it and a replay can't make a second | |
| `userId` | Server, fixed | For a brew, its `loggedBy` | |
| `source` | Fixed | `brew`, `preset` or `custom` | |
| `brewLogId` | Server, fixed | The brew, or null | null |
| `consumedAt` | Client | Instant. For a brew always its `brewedAt` | Now |
| `label` | Client | 1 to 60. For a brew, its `snapshotCoffeeName`, cut to 60 | Required |
| `caffeineMg` | Client | Whole, 0 to 2000, for **one** serving. For a brew, its `snapshotEstimatedCaffeineMg`, with no upper limit in the row schema or the database: 200 g of cold brew is over 2000 | Required |
| `servings` | Client | 0 to 20, 2 decimals | 1 |
| `deletedAt` | Server | Set by `deleted: true`, cleared by `deleted: false` | null |

**What an entry counts for is always `caffeineMg × servings`.** For a brew, one serving is the whole brew, so
`servings` is the part of it this user drank: 0.5 for half of a shared carafe, 0 for one made for somebody
else. For an outside drink it is how many. The dose of the brew never changes.

- The create request of a brew carries `servings` for its entry (1 when left out). It is not a field of the
  brew, so the device's row has it as a device-only field. An edit of a brew does not take it: when the logger
  changes servings too, the device makes a second `write()` that changes only the entry.
- POST makes only `preset` and `custom` entries. `brew` answers 400.
- PATCH on a brew's entry takes `servings` alone; everything else follows the brew and answers 400. Set 0
  rather than deleting it. Other entries take `consumedAt`, `label`, `caffeineMg`, `servings` and `deleted`.
- `brewLogId` is a foreign key that removes the entry with its brew.
- Editing a brew leaves `servings` alone, and so does deleting and restoring it.

### Caffeine presets

Used while `caffeinePresets` is null. The amounts are typical ones **(default)**.

| `id` | Label | mg |
| --- | --- | --- |
| `latte` | Cafe Latte | 126 |
| `drip` | Drip Coffee | 95 |
| `black-tea` | Black Tea | 47 |
| `green-tea` | Green Tea | 28 |
| `matcha` | Matcha | 70 |
| `energy` | Energy Drink | 80 |
| `soda` | Soda | 34 |

## Computed, never stored

Effective age, freshness, translated grind readings, predictions, active caffeine, daily totals and cost per
cup come from the engine in `packages/shared` ([algorithms.md](algorithms.md)). The snapshots, `deductedGrams`,
`thawShare` and `status` are its only results written down.

## Invariants

1. Every product row is reachable only through membership of its bar, and settings and caffeine entries only by
   their user.
2. `remainingWeightGrams` never includes frozen beans, and no balance is below 0.
3. Logging a brew and then deleting it, with nothing in between, leaves every weight as it was.
4. A deleted brew has `deductedGrams` 0 and a deleted caffeine entry. A brew that is not deleted has exactly one
   entry, with its id.
5. `status` always equals `bagStatus()` of the bag and its portions committed in the same transaction.
6. `thawShare` is null exactly while `thawedAt` is.
7. A logged `grindSetting` never changes unless the user edits that brew.
8. A snapshot never changes through a write to another row.
