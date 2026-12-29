# Sync: where the code is

Synced rows, offline writes, the protocol gate, the installable app and its updates. How they work is in
[docs/sync.md](../sync.md), the decision is ADR 0003, and the rules are in [sync.md](../rules/sync.md).

## On the server

`apps/server/src/routes/shapes.ts` is the only way to Electric. `SHAPES` there lists what is synced.
`packages/shared/src/protocol.ts` has the protocol and what each side does when they differ.
`apps/server/src/db/walNudge.ts`, set up in `client.ts`, wakes Postgres when it is late to tell Electric of a transaction.

## On the web

Paths are in `apps/web/src/lib`. Start in `collections.ts`: `write()` and the engine behind it.

| File | Has |
| --- | --- |
| `synced/*.ts` | One collection each: its schema, key and requests |
| `syncedCollection.ts` | What makes one of them: the stream, the device's copy and the registry. Opens the account's data as it loads |
| `collections.ts` | The outbox: storing, sending, undoing, `predict`, and showing older changes under newer ones |
| `blockedWrites.ts` | What a change that is refused on its way is called, and which later ones cannot do without it |
| `takenWrites.ts`, `shapeLog.ts` | Changes the server has and the device has not saved, and where each stream is in its log |
| `localStore.ts` | The SQLite database, on OPFS or Android's own, the IndexedDB outbox, and what tells whether the server can be reached |
| `outboxLeader.ts` | Which tab has the outbox, and that it goes on when the device cannot store how a try went |
| `finishedWrites.ts` | Takes what is done out of the outbox, in order also when the device's storage fails |
| `compatibility.ts`, `shapeFetch.ts` | The protocol, an ended session, and answers that are not Electric's |
| `shapeRetry.ts` | When a stream that got no answer tries again |
| `signOutMark.ts` | Whether an account is signing out, or its changes are being counted for that: nothing is saved or sent then. And the account's locks, with what lets a sign-in go ahead of a stuck sign-out |
| `writeRequests.ts` | Request bodies from what the outbox kept of a change |
| `syncStatus.ts` | What `SyncIndicator` shows |
| `localData.ts`, `leavePage.ts` | Deleting an account's data, and leaving a page only when nothing is lost by it |
| `updates.ts`, `webUpdates.ts` | When to ask for the protocol and a newer build, and reloading into one |

- `bars.ts` and `userSettings.ts` are the pattern for reading and changing one row. `grinders.ts` and `bags.ts` are the one for lists,
  and for a change that also changes other rows.
- `components/SyncHost`, in `AppShell`, starts all of it on every signed-in page. It has a place of its own there, so a
  fold never starts it again. `components/SyncIndicator`, in `PageHeader`'s toolbar, and `components/WebUpdatePrompt`
  (`AppUpdatePrompt` in the Android app) say what it has to say.
- `components/BarSettings` shows and changes the bar's zone, among [other settings](settings.md). The E2E tests of sync and the smoke test watch it there, at
  `/settings/bar` (`expectBarOf` and `zoneShown` in `e2e/helpers.ts`, `shows` in `scripts/production-offline.mjs`).
- `src/sw.ts` is the service worker. `vite.config.ts` has what it caches, the manifest and each channel's icons.
- `patches/` changes two SQLite persistence packages: the core, and the browser's worker. `lib/collections.ts` uses private parts of `@tanstack/offline-transactions`:
  run its tests and the sync E2E when that package changes.
