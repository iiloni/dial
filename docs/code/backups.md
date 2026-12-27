# Server backups: where the code is

What they hold and how to use them is in [docs/backups.md](../backups.md), and why in [ADR 0007](../decisions/0007-server-backups.md).

## The server

Paths are in `apps/server/src/backups`. Start in `operations.ts`: `createBackup` and `restoreBackup` are what everything else calls.

| File | Does |
| --- | --- |
| `operations.ts` | Making and restoring one, step by step |
| `postgres.ts` | `pg_dump`, `pg_restore` and `psql`, the scratch database, swapping the rows, and what each connection sets (`lockTimeout.ts` for tests to shorten) |
| `archive.ts`, `zip.ts` | The file: its manifest, checksums and what is refused |
| `store.ts` | The folder: listing, names, pruning, free space, `schedule.json` and `update.json` |
| `service.ts` | One backup or restore at a time in the app, the daily schedule, the look for what a cut-off restore left, what a stop waits for (`lib/shutdown.ts`), and what the page is told |
| `beforeUpdate.ts` | The backup before an update, called by `db/migrate.ts` |
| `access.ts` | Download tickets |
| `errors.ts` | What an admin is told, and which failures left the old rows certainly in place |
| `cli.ts` | The commands, built to `dist/backups/cli.mjs`. `scripts/backup.sh` and `dev.sh backup` run it |

The routes are in `routes/backups.ts`, and `app.ts` answers `503` while a restore runs.

## The app

`components/ServerBackups` on `routes/_app/settings/admin/backups.tsx`, with its requests in `lib/serverBackups.ts`. It asks the server and
keeps nothing on the device. A backup and a restore run on the server after it has answered, so the page asks how they went.
Opened during a restore, it has no session yet: `routes/_app/settings/admin.tsx` asks for one until the server answers.

Sync has no code for a restore. A device whose shape was emptied is told to start over, and the outbox tries again after `503` and `401`
([sync.md](sync.md)). Electric gets to the restored rows a moment after the restore is reported done. Until then a shape still
answers with the rows from before it, and just as it is dropped with a `409` or without rows.

## Testing

- `operations.integration.test.ts` compares every row after a restore, on an empty server and on one with other data, and has every way that
  one can fail, one that is killed too. `./scripts/dev.sh exec pnpm --filter @dial/server exec vitest run src/backups`.
- `e2e/restore.spec.ts` restores under four devices. It changes the whole server, so it is tagged `@alone`: CI runs it in a
  step of its own, and locally `E2E_ALONE=1 ./scripts/dev.sh e2e restore.spec.ts` does. `e2e/backups.spec.ts` covers the page.
- `./scripts/dev.sh production-smoke` runs `scripts/production-restore.mjs`: the built image, `scripts/backup.sh`, and a phone that was away.
  Before that it stops the server during a backup.
