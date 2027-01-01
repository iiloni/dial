---
paths:
  - "apps/web/src/lib/**"
  - "apps/web/src/routes/**"
  - "apps/web/src/sw.ts"
  - "apps/server/src/db/**"
  - "apps/server/src/lib/**"
  - "apps/server/src/routes/**"
  - "apps/server/drizzle/**"
  - "packages/shared/src/**"
  - "patches/**"
---

# Sync, the outbox and the device's database

**Read [docs/sync.md](../sync.md) before adding or changing a synced collection.** It has how rows and edits travel, the
steps to add or change a collection, the known limits and how to test.

## Reading and writing

- Read synced rows from their collection and change them only through `write()` (`apps/web/src/lib/collections.ts`), from an
  operation in `lib/<name>.ts`. The last write wins per field, and every request may arrive twice.
- **An edit always changes a synced column and answers its real `txid`**, also when every value is what it was.
  `{ txid: null }` is only for a create that adds nothing and a delete that finds nothing, with an `appliedTxid` if the server
  has what was asked for (`alreadyMade` and `'gone'`, `apps/server/src/lib/writes.ts`). Setting or clearing `deletedAt` is an
  edit. Don't send a request that is meant to change nothing.
- **Rows the server changes besides the request's own are made inside `predict`**, in every collection they are in. The server
  must change each of them in the same transaction, `updated_at` included, or the device waits for a `txid` that never streams.
- Every write to a synced table is made inside `db.transaction`, a single statement, a background job and a clean-up too.
  `db/walNudge.ts` covers no other write, which could then reach devices about 20 seconds late.
- A row read from a collection also has the collection's own `$` fields. Parse it with its schema before you keep or compare it.
- A collection is one file in `lib/synced/`, found by where it is. Nothing lists them.
- `lib/collections` and `lib/synced/*` open the account's data as they load. Import them only from components that the router
  loads lazily: anything else would open the data on the sign-in page, or before `finishSignOuts` has deleted what a signed-out
  account left.
- Anything new that a device keeps per account is named after the user id and deleted in `lib/localData.ts`.
- Before the app reloads or leaves a page by itself, wait for `prepareToLeavePage()`.

## The outbox and what the server has taken

- A change the server has taken leaves the outbox and is shown by `lib/takenWrites.ts` until its rows are saved. It must never
  cover a newer row. `docs/sync.md` has how that is decided. Keep `GIVE_UP_MS` at 30 seconds.
- Every transaction on the outbox's IndexedDB, a read too, commits before the page does anything else: a change waits behind the
  others, those of other tabs too, and a reload undoes one that still waits. So none may write what depends on its own read.
- Tabs share the record of a taken change. Once it is stored, change it only through `revise` (`lib/localStore.ts`), which reads
  and writes apart, under a Web Lock. No change the user makes may wait for that lock.
- Take a change that is done, or a part of one, out of the outbox only through `finished` (`lib/finishedWrites.ts`). On a device
  whose storage fails, an older one could otherwise stay behind alone, and the next page would send it over the newer one.
- Say "Blocked" only of a refusal that Dial did not give while the server itself answers (`isServerThere`). A collection whose rows
  name others lists them in `needs`, `mentions` and `holds`, or a discarded change leaves some that the server refuses.
- While an account signs out, no change of it is saved or sent (`lib/signOutMark.ts`). `sendUnlessHeld` keeps every request of
  the outbox, so whatever wakes that needs no check of its own. Keep a change waiting there: an error would count as a failed
  try, and split or undo the write. The outbox sends with `sendChange`, and nothing else does.
- While the changes are only counted again (`isHeld`, but not `isLeaving`) nobody has agreed to lose them, so delete nothing
  then. Every place that signs out passes the number its user agreed to lose, and asks again if that returns another. `null` is
  for a user who was told that all goes, as with a deleted account.
- A sign-in goes ahead of a stuck sign-out after 20 seconds. So ask `stillMarked` before each step that deletes something of an
  account, and take the account's locks through `withLock`, or `withFreeLock` where nothing may wait.
- The outbox gives up on errors whose message names a 4xx. Errors it tries again keep their fixed messages
  (`classifyWriteError`).

## Shapes and storage

- Every answer of the shape proxy says `Cache-Control: no-store`, errors too, and the device asks with `cache: 'no-store'`.
- `onServerBack` (`lib/compatibility.ts`) ends the outbox's wait. It fires only for a return: the compatibility check is
  answered after it had not been, or a shape that had itself failed gets through while no proxy refuses the last write.
  Each of the two tells at most every 30 seconds, counted from a return while changes waited, until the outbox first tries
  another change (`noteFirstTry`). Anything more would have a change that keeps failing sent in a loop.
- After a failure a shape asks without `live` until it gets through (`canTellOfReturn`), or the server would hold the request
  that tells of its return. Once in 30 seconds at most, or a shape whose live requests alone fail would be asked without end.
- Only a connection, the compatibility check or a stream that was away itself may call `tryAgainSoon`, never `onServerBack`:
  a shape that syncs must not hurry one that keeps failing. Nor may `onServerBack` lead to `offline: false`, or a shape that a
  proxy lets through (`noteLetThrough`) count as a return. Listen with
  `onConnection` (`lib/localStore.ts`) for both.
- A page goes on from the device's rows, also in shapes with a subquery, whose "tags" Electric's collection does not save.
  `Stream` and `fetchFor` (`lib/shapeLog.ts`) look for what needs them, rows that move out, and then take all rows again. So
  they do when Electric's client goes back to the log's start without a 409, which its collection is not told.
  `fetchFor` relies on the `cache-buster` that `@electric-sql/client` adds to a request from the start (`offset=-1`) only once it
  has told its collection of a 409. An update of Electric, `@electric-sql/client` or `@tanstack/electric-db-collection` must
  pass `lib/shapeLog.test.ts` and `e2e/start-from-saved.spec.ts`.
- Electric names a shape's rows by its key columns, so `bar_id` is synced where it is part of the key. Devices drop it.
- New columns in a shape need a higher `version` of its collection. A collection's `id` never changes.
- `patches/` has two fixes to the SQLite persistence. A collection that a higher `version` resets must also forget where it was in
  its shape. In the browser, a tab must undo a save that another tab left half done. An update of these packages carries both
  over, or drops one that upstream has fixed. For the second, run `e2e/shared-database.spec.ts` with `--repeat-each=20` first:
  without its wait for another tab's files, only some runs fail.
- After an Electric upgrade, or a change to a shape's `where`, run `e2e/sync-api.spec.ts` and `e2e/sync-taken.spec.ts`: taken
  changes rely on Electric streaming every edit.
- An E2E test of sync that sometimes fails is a possible fault in sync, not a flake, until you know why.
