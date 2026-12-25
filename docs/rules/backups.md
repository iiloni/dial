---
paths:
  - "apps/server/src/backups/**"
  - "apps/server/src/routes/backups*.ts"
  - "apps/web/src/components/ServerBackups/**"
  - "apps/web/src/lib/serverBackups.ts"
  - "packages/shared/src/backups*.ts"
  - "scripts/backup.sh"
  - "scripts/production-restore.mjs"
---

# Server backups

What a backup holds and does is in [docs/backups.md](../backups.md), which operators read: change it with the behavior.

- **Never list tables.** A new one must be backed up and restored without a change here. What is left out is in `CREDENTIAL_TABLES`.
- A restore writes rows inside its one transaction, never through a route or `lib/`, which would move weights and caffeine again.
- Nothing before that transaction changes the live data, except the migrations. Whatever fails leaves the rows as they were: add its case to
  `operations.integration.test.ts`.
- Keep the tables themselves. Electric follows them, and devices start over because they are emptied.
- What runs at startup must not throw or wait without an end, and keeps a limited number of files.
- Every route is under `/api/admin/backups`, behind `requireAdmin`. Only `download` is outside, with its ticket.
- A backup of an older version must still restore. Read a manifest's new fields as optional.
