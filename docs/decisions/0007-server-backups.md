# 0007: Server backups and restore

Status: accepted (2026-12-25)

## Context

Years of someone's brews are on a server they run themselves. They need a way back from a bad update, a mistake or a lost disk. The three
sibling apps have the same answer. Dial takes Bounce's, the newest one without attachments.

## Decisions

- **The whole database, but sessions.** `pg_dump` and a manifest in one zip. Nothing lists Dial's tables, so a new one is backed up without a
  change. A backup gets copied around and a session is a way in, so `session` is left out, also when a file that has it is restored.
- **A restore swaps rows, in one transaction.** The file is proved good in a scratch database first. Then the live tables are emptied and
  filled as rows, never through the API, which would move weights and caffeine again. The tables are not dropped, so Electric keeps following
  them, and emptying them makes every device start its shapes over.
- **Queued changes survive a restore.** They wait in each device's outbox, through the `503` while the server restores and the `401` after it,
  and apply to the restored data. One to a row that is gone is refused, and the app says so. Dropping the queue would lose work that nothing
  else has.
- **A failed update backup does not stop the server.** The siblings refuse to start. On a full disk that keeps a server down until somebody
  finds the logs. Dial tries three times, updates, and tells the admin on the Backups page.
- **A restore's safety backup is made last**, once the file has proved good. Three are kept, and failed attempts must not push out the one
  that matters.
- **No password is asked for again** before a restore. The page says what is replaced and how old the backup is, and the safety backup undoes
  it.
- **Any other secret may restore it.** The siblings record a fingerprint of `BETTER_AUTH_SECRET` and warn when it differs. Nothing in Dial's
  database is encrypted or signed with it but sessions, so Dial does not.
- **Admins only, checked at the server.** A download is a plain link, which cannot carry the session's token. It has a ticket for one file and
  one minute, and the server checks again that its user is an admin. The request log leaves the ticket out.

## Consequences

- Backups are not encrypted, and hold password hashes. The docs and the page say to keep them safe.
- They are on the database's disk unless `DIAL_BACKUPS_MOUNT` says otherwise.
- Where Dial's database user is not a superuser, a file written to do harm runs with that user's rights over the live database.
- A restore needs room for copies of the data, for what Postgres logs meanwhile and for the safety backup, about seven times the database's
  size, or more where its text repeats itself, and nobody can use the server meanwhile.
- An update can go ahead without a backup.
- An invite used or revoked since the backup may work again.
