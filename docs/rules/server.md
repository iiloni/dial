---
paths:
  - "apps/server/**"
---

# The server

- The production server sends a content security policy (`lib/securityHeaders.ts`) that Vite's dev
  server does not. A script, frame or request to another origin works in development and is blocked in
  production until the policy allows it. Its WebAssembly and data URL allowances are for the device
  database.
- `./scripts/dev.sh generate` makes the migration for an edit to `src/db/schema.ts`. It asks whether
  a change is a rename, which only works in a terminal. Without one it writes nothing, so run it in
  a pseudo-terminal, such as tmux, to answer. Commit the
  generated SQL, snapshot and journal. Only one agent changes the schema at a time (Drizzle
  migrations are numbered; see `WORKTREES.md`).
- Every synced table uses `syncedUpdatedAt` for its `updatedAt`, and every write answers `currentTxid` from its own
  transaction. Test an edit with `expectEditTouchesRow` (`src/testing/server.ts`). Which answers may be null is in
  `docs/data-model.md`. A repeated create names the row's `xmin`, so nest no `tx.transaction` around a write to a synced
  table: a savepoint has a number that never streams. A create looks for its row before anything the first try may have
  changed. New create and delete routes go into `routes/replays.integration.test.ts`.
- Open connections to Postgres with `connect` in `src/db/connect.ts`, never with `postgres()`: one that is cut off could
  otherwise stop the server. A test that hands its own client to the server's code opens it the same way. Such a client cannot
  send or read arrays: keep lists in `jsonb`, and pass one to a query with Drizzle's `inArray` or the client's `sql(list)`, not
  as a parameter for `ANY` or `unnest`. Use `sql.begin`, not `sql.reserve()`, which never answers on a new connection.
- Integration tests that need Postgres read `DIAL_TEST_POSTGRES`, which is set only inside a stack.
  Name these files `*.integration.test.ts`: CI runs just those, with `./scripts/dev.sh test-postgres` on desktop shard 4.
  That stops the stack's server meanwhile, which would clear the copies that the restore tests look at.
  The local `./scripts/dev.sh check` runs all tests against the stack.
