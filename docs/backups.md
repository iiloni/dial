# Server backups

A backup is one file with everything on a Dial server. Admins make, download, upload, restore and
schedule them in **Settings > Backups**, and `scripts/backup.sh` does the same on the server's host,
also when Dial cannot start. The first account on a server is its admin. Why it works this way is in
[ADR 0007](decisions/0007-server-backups.md).

## What is in one

Every table in the database, so a new feature's data is included without a change here: accounts with
their password hashes, invites, bars and who belongs to them, grinders and their Burr & Zero Log,
brewers, coffees, bags, frozen portions, brews, caffeine and settings. Deleted brews and other deleted
rows are in it too, as the marks that tell devices they are gone.

Not in it:

- **Sessions.** After a restore everyone signs in again, except the admin who started it in the app, if
  the backup has their account. A backup can therefore not be used to take over a signed-in device.
- **The server's own settings**: `.env`, `BETTER_AUTH_SECRET`, TLS and proxy configuration, and the backup
  schedule. Keep a copy of `.env` yourself.
- **What a device has not sent yet.** It is still on that device, and is sent after a restore.

**Keep backups safe.** They are not encrypted, and hold password hashes and everyone's data. Files
are readable only by the user that owns them. Keep copies as carefully as the server itself, and at
least one of them off the server.

## The file

`dial-backup-<UTC date>_<time>-<kind>.zip` holds `database.dump` (Postgres's custom format) and
`manifest.json`: the format and its version, the release that made it, the newest migration, how many
accounts and brews it has, and the size and SHA-256 of the dump. Any unzip tool opens it, and
`pg_restore` reads the dump without Dial.

| Kind | Made | Kept |
| --- | --- | --- |
| `manual` | In the app or by the script | Until deleted |
| `scheduled` | Daily at a time in a time zone. A server that was off then catches up | 7, or 1 to 365 |
| `update` | Before a new version first touches the database | `DIAL_UPDATE_BACKUPS_KEPT`, 10 |
| `pre-restore` | Just before a restore replaces the data | 3 |
| `upload` | From a file, once checked | Until deleted |

Each kind is counted by itself, so the daily schedule never removes one made by hand. A backup is not
started without free space for it. A scheduled one that fails is shown on the page, and tried again the
next day. Turning the schedule on, or moving its time, starts it the next time that time comes, unless that
day's has run already. That also goes for a backup that is only about to begin when the schedule is changed.

## Where they are

Compose keeps them in the `backup_data` volume, at `/data/backups`. That covers a mistake and a bad
update, but not a lost disk. For that, set `DIAL_BACKUPS_MOUNT` in `.env` to a folder on another disk
that the container's `node` user (UID 1000) can write to, or download copies.

```dotenv
DIAL_BACKUPS_MOUNT=/mnt/backups/dial
```

Without a volume, backups are deleted with the container. The page warns about it, and the command line
refuses to make one unless given `--allow-ephemeral`. To copy finished backups elsewhere with rsync,
restic or the like, leave out `.tmp/`. Only one Dial server may use a folder.

## Restoring

Restoring replaces **everything** on the server with the backup. What was added or changed since is
gone, and so are accounts made since. The app and the script first say how old the backup is and what
it has.

1. The file is checked: that it is one of Dial's, whole and undamaged, and from this version or an
   older one.
2. It is loaded into a scratch database and brought up to date there. A backup without an admin account
   is refused.
3. The data as it is now becomes a `pre-restore` backup. Restore that one to undo the restore.
4. The tables are emptied and filled in one transaction.

If any step fails, the server goes on with the data it had. The `pre-restore` backup is deleted again when it
is certain that all of that data is back, so that it does not take the place of an older one. After a lost
connection to Postgres, or on a database that was migrated for the restore, it stays.

A restore that loses its connection to Postgres ends in about a minute at most, also when a proxy in front of Postgres
still takes connections and closes them. The server then answers again.

A server that is stopped, as by an update or a restart, gives a backup or restore under way what is left of 8 seconds
([deployment.md](deployment.md#stopping-and-restarting)). One that takes longer is cut off. A backup then leaves no file in the
list, only pieces in `.tmp/`, and a scheduled one is not made again before the next day. A scheduled one that was only
about to begin is made at the next start.

A restore that is cut off or killed halfway changes nothing either, but leaves copies of the data: a scratch database and files in
`.tmp/`. Postgres can take a minute to notice the kill, and until then it keeps the tables locked and the scratch
database counts as in use. So the server looks for one five times, a minute apart, after it starts and after each
restore of its own, and never while it makes or restores a backup. A time that it cannot reach Postgres does not count,
one that Postgres refuses does. Each restore looks as well, before it begins. Another Dial server on the same Postgres
looks too, and leaves alone a copy that any connection of a restore still works for. The files go once nothing has
worked on them for five minutes, by a running server or the next restore.

While it restores, it answers `503` to everything but its health and compatibility checks.

**Devices** fetch everything again and end up with what the server has, whatever they had before. A
change that was made offline and not sent yet is kept, and sent once its user signs in again. If it
changes something that the backup does not have, it cannot be saved, and the app says so. Someone whose
account is newer than the backup cannot sign in, and needs a new invite.

An invite that was used or revoked since the backup may work again. Revoke it on the Users page.

Restore only files you trust. The database user needs `CREATEDB` and to own the tables. A superuser, which
Compose sets up, loads the file as a temporary role without rights. A user that is not a superuser but
can reach the database host's files or programs is refused. Any other user, such as a plain owner of Dial's
database on a shared Postgres, loads the file with its own rights: one written to do harm could then destroy
Dial's live database before anything is checked.

Backups also work when `DATABASE_URL` goes through a pooler such as PgBouncer in session mode. As a superuser, a restore makes a
role that the pooler usually does not know, and then stops before it changes anything: restore with a `DATABASE_URL` that
goes to Postgres itself.

A restore needs free space for a while, about seven times the size of the database: for copies of the data, and
for what Postgres logs meanwhile. Long notes that repeat themselves take less room in the database than written out as text,
which a restore does once. So it counts that text first, without writing anything, and asks for more where it is larger
than the database. Another 64 MB always stay free. It does not start without that, and the message that
refuses it names all that has to be free. The server cannot see the database's disk, so it looks for all of it where the
backups are, also when that is another disk.

## The script

Copy `scripts/backup.sh` next to the server's Compose file, or run it from a checkout. `DIAL_COMPOSE_DIR`
says where the Compose file is when it is elsewhere, and `DIAL_APP_SERVICE`, there or in the `.env` beside that
file, what the app's service is called when that is not `app`.

```bash
./backup.sh create
./backup.sh list
./backup.sh inspect <backup>
./backup.sh export <backup> [file.zip]
./backup.sh import <file.zip>
./backup.sh restore <backup or file.zip>   # asks first; -y does not
./backup.sh prune --kind manual --keep 5
```

`restore` stops only the app, restores in a container of its own and starts the app again, also when
the restore failed. Don't run the script while the app itself is making or restoring a backup.

**To move to another server**, start the same or a newer version there, run `restore` with the file, and
sign in. Use the old `BETTER_AUTH_SECRET` if you can, though nothing in a backup depends on it.

## Updates

[deployment.md](deployment.md#updating) has how to update. Before a new version first touches the database,
the server makes an `update` backup by itself. It
does so when migrations are waiting, or when the release is not the one that ran last. An image without a release, such as
one built from a checkout, counts as another one than any release. A server that
restarts over and over makes one, not one each time.

**A failed one does not stop the server.** After three attempts it updates without, and Settings > Backups
says so and why until there is a newer backup. `DIAL_UPDATE_BACKUPS=false` turns these backups off.

After a bad update, restore the `update` backup with the current version if that one starts: it brings the
data up to date again. An older version cannot restore into a newer database, and must not run on one. To go
back to one, follow [Going back to an older version](deployment.md#going-back-to-an-older-version), which sets the newer database
aside first.

The Dockerfile's `POSTGRES_MAJOR` follows the Postgres in Compose. The two change together.

## Development

`./scripts/dev.sh backup <command>` runs the same commands against the worktree's database, and keeps its
backups in the ignored `.backups/`. Development stacks make no `update` backups. How to test a change is in
[the code map](code/backups.md).
