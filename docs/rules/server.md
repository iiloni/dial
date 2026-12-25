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
- Integration tests that need Postgres read `DIAL_TEST_POSTGRES`, which is set only inside a stack.
  Name these files `*.integration.test.ts`: CI runs just those in Docker, on the first Android shard.
  The local `./scripts/dev.sh check` runs all tests against the stack.
