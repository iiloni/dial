# Running a Dial server

For whoever runs Dial on their own server. There are two ways, and they differ only in where Postgres is:

- [Dial alone](#dial-alone) brings its own Postgres.
- [Beside other apps](#beside-other-apps) adds Dial to a Compose directory that already runs one, such as for Catch, Throw or Bounce.

Both need Docker with Compose 2.24.4 or newer, a domain name, and a reverse proxy that serves it over **HTTPS and HTTP/2**:

- **HTTPS**, because browsers keep pages offline, install an app and hold the screen awake only on a secure page. The Android app refuses
  a server without it.
- **HTTP/2** (or 3), because the app holds a request open for each kind of row it syncs. Over HTTP/1.1 a browser opens six connections to a
  server at most, so those requests take them all and everything else waits. Dial itself speaks HTTP/1.1, which is fine between it and the
  proxy.

Images are at `ghcr.io/iiloni/dial`: `stable`, `preview`, or one version such as `0.1.0`. [The releases page](https://github.com/iiloni/dial/releases)
says whether there is one yet. If not, build one in a checkout with `docker build --target production -t dial:local .`, and use `dial:local`
wherever this guide names an image. Skip `docker compose pull` then, and update without `update.sh`: make a backup, build, and run
`docker compose up -d --wait`.

## Dial alone

1. Make a folder outside any checkout. From [the repository](https://github.com/iiloni/dial), at the release you install, copy into it:

   | File | As |
   | --- | --- |
   | `docker-compose.yml` | `compose.yaml` |
   | `.env.example` | `.env` |
   | `scripts/backup.sh`, `scripts/update.sh` | the same names, executable |

2. Fill in `.env`, and run `chmod 600 .env`:

   | Setting | Value |
   | --- | --- |
   | `BETTER_AUTH_URL` | The address people will open, such as `https://dial.example.com` |
   | `BETTER_AUTH_SECRET`, `POSTGRES_PASSWORD`, `ELECTRIC_SECRET` | One `openssl rand -hex 32` each. **None has a default**, `ELECTRIC_SECRET` included: Dial does not start without them. |
   | `DIAL_BIND_ADDRESS` | `127.0.0.1` when the proxy is on the same machine |

   Keep a copy of `.env` somewhere safe: backups do not have it.
3. Start it:

   ```bash
   docker compose pull
   docker compose up -d --wait
   curl --fail http://127.0.0.1:3300/api/health
   ```

4. [Set up the proxy](#the-proxy), then go on at [First steps](#first-steps).

## Beside other apps

Dial gets a database, a database user, an Electric and a port (3300) of its own, in the Postgres that is there. The other apps keep running
throughout. What they share is that Postgres: it going down, or its disk filling up, stops them all. Use a Postgres for each app if whoever
gets hold of one app's database password must not get further: step 3 says why.

Your Compose file needs a service called `postgres` with a health check, running **Postgres 17** with `wal_level=logical`, as Throw's
combined example has. Back up the other apps before you start.

1. Copy into the folder with your Compose file: `deploy/shared/compose.dial.yaml`, `scripts/backup.sh` and `scripts/update.sh`.
2. Add the lines of `deploy/shared/.env.example` to your `.env`, and fill them in. `COMPOSE_FILE` must name your Compose file first, and then
   Dial's. If you have other `backup.sh` and `update.sh` files, give Dial's another folder and set `DIAL_COMPOSE_DIR` to this one.
3. Add Dial's database and user. The command needs `POSTGRES_PASSWORD`, the password of that Postgres's administrator, and `POSTGRES_USER`
   when that is not `postgres`. They come from `.env`, or put them in front of this one command:

   ```bash
   docker compose run --rm dial-database
   ```

   It says whether `wal_level` is right, how many replication slots are left, and whether Dial's user can connect to another app's database.
   It cannot read tables there, but Electric's right to replicate lets whoever has its password follow the changes. Close each database it
   names to all but its owner, as Throw's combined example does, after checking that nothing else connects to it with another user:

   ```sql
   REVOKE CONNECT ON DATABASE throw FROM PUBLIC;  -- its owner keeps the right to connect
   ```

   Dial needs one free slot. More slots means `max_replication_slots` and `max_wal_senders` on Postgres's command line, and a restart.
   Running the command again changes nothing. Dial's user owns its database and is no superuser. A restore then loads a file with that
   user's rights, so [restore only files you trust](backups.md#restoring).
4. Start Dial, and only Dial:

   ```bash
   docker compose pull dial dial-electric
   docker compose up -d --wait dial
   curl --fail http://127.0.0.1:3300/api/health
   ```

5. [Set up the proxy](#the-proxy), then go on at [First steps](#first-steps).

In the rest of this guide, write `dial` for the service `app`, and `dial-electric` for `electric`.

**Don't leave Dial's Electric stopped.** Its replication slot makes Postgres keep every change of *every* app until Electric has read it, and
that fills the disk. To stop Dial for more than a day or so, drop its slot, as in [Removing Dial](#removing-dial). Electric makes a new one
when it starts.

## The proxy

Send the domain to port 3300, with its `Host` header kept. Publish neither Postgres nor Electric. The proxy has to let large and slow
uploads through, or a backup cannot be uploaded in the app: Dial itself allows them an hour. With [Caddy](https://caddyserver.com), which
gets the certificate and speaks HTTP/2 by itself, this is all:

```
dial.example.com {
    reverse_proxy 127.0.0.1:3300
}
```

| Proxy | Mind |
| --- | --- |
| nginx | `http2 on;`. Requests stay open while nothing changes: `proxy_buffering off;` and a `proxy_read_timeout` of at least `60s`. For uploads, `client_max_body_size 0;` and `proxy_request_buffering off;`. |
| Traefik on Docker | HTTP/2 comes with TLS. Put only Dial's app on Traefik's network, with a router and a service of its own names, and the service's port at `3000`, the one inside the container. Version 3 cuts an upload off after 60 seconds: raise the entry point's `transport.respondingTimeouts.readTimeout`. |

Check that it is HTTP/2, which has to print `2`:

```bash
curl --silent --output /dev/null --write-out '%{http_version}\n' https://dial.example.com/api/health
```

`TRUSTED_PROXIES` (`DIAL_TRUSTED_PROXIES` beside other apps) is the proxy's address as Dial sees it. Without it, everyone counts as one address
for the limit on sign-in attempts. `.env.example` says how to find it. Name one address, not a range.

## First steps

1. **Sign up at once.** The first account is the server's admin. After it, nobody can make an account without an invite from
   **Settings > Users**, unless `REGISTRATION=open`.
2. **Turn on the daily backup** in **Settings > Backups**, and send backups to another disk ([backups.md](backups.md#where-they-are)).
   The folder must be writable by UID 1000 and belong to one server only.
3. **Try a restore** before you rely on it: make a backup, change something, restore. It needs free space of about seven times the database's
   size.
4. **Phones:** on an iPhone, open the address in Safari and add it to the Home Screen. On Android, install the APK from the releases page, of
   the channel your server runs.

## Updating

Updating is one command. It backs up Dial's database with the version that is running, pulls the image, and replaces only Dial's own service:

```bash
./update.sh
```

- With `DIAL_IMAGE` at `stable` or `preview` that gets the channel's newest. To choose a version, set `DIAL_IMAGE` to it first, such as
  `ghcr.io/iiloni/dial:0.2.0`.
- A new version may take a few minutes to answer: it brings the database up to date first, and makes a backup itself unless `update.sh` just did.
- If the backup fails, the update stops with Dial still running as it was.
- The last line says which image ran before. Keep it for going back.
- Android apps then offer the same version by themselves.

A release's notes say when `compose.yaml` or `.env` need a change. `update.sh` never updates Postgres or Electric, and **a new major version of
Postgres does not open an old one's volume**: leave its version alone unless the notes say how.

## Stopping and restarting

`docker compose stop`, `restart` and an update let the server stop by itself, usually in under a second and with exit code 0. It takes no
more connections, then:

- Requests under way get up to 2 seconds for their answer. An upload or download of a backup that takes longer is cut off: start it again.
  A device sends a change without an answer again, and one that was saved already is not made twice. An answer closes its
  connection, so that a proxy sends nothing more on it.
- An app's open request for changes is closed at once. The app asks again when the server is back.
- No scheduled backup begins any more: the next start makes it. A backup or restore under way gets what is left of 8 seconds. What becomes of a longer one is in [backups.md](backups.md#restoring).
- After 8 seconds it exits in any case.

Docker kills a container after 10 seconds, so leave `stop_grace_period` out or above that. A Compose file with its own `command` for Dial
has to start the server with `exec`, as the image does. While the container still makes its update backup or migrates, a stop takes those 10
seconds and ends in a kill (exit code 137). The next start does the migration again.

## Going back to an older version

**Never run an older version on a database that a newer one has changed.** It may even start, but it does not know what the newer one
changed. First compare the newest migration of the two versions:

```bash
for version in 0.1.0 0.2.0; do docker run --rm ghcr.io/iiloni/dial:$version sh -c 'ls drizzle/*.sql | tail -n 1'; done
```

**The same twice:** the database did not change. Set `DIAL_IMAGE` to the older version and run `docker compose up -d --no-deps --wait app`.

**Different:** the older version needs the data from before the update. **What was logged since is not in it.** Changes that devices have
already sent are gone from them too, after they sync. If the newer version runs at all, waiting for a fix may be the better choice.

These steps set the current database aside and delete nothing in it. Other apps in the same Postgres keep running.

1. Find the `update` backup made at the update, and copy it out of its volume. `inspect` says which version it is from: that must be the one
   you go back to.

   ```bash
   ./backup.sh list
   ./backup.sh inspect <backup>
   ./backup.sh export <backup>
   ```

2. Stop Dial and its Electric, and rename the database. Beside other apps, the user is `postgres`, or whoever administers it:

   ```bash
   docker compose stop app electric
   docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U dial -d postgres <<'SQL'
   SELECT pg_drop_replication_slot(slot_name) FROM pg_replication_slots WHERE database = 'dial';
   ALTER DATABASE dial RENAME TO dial_before_rollback;
   SQL
   ```

3. Make an empty one:
   - **Dial alone:** `docker compose exec postgres createdb -U dial dial`
   - **Beside other apps:** `docker compose run --rm dial-database`
4. Remove what Electric kept of the old database. It holds nothing of its own. Its volume is `dial_electric_data` for Dial alone; beside other
   apps `docker volume ls` shows it, ending in `dial_electric`. **Remove no other volume, and above all not Postgres's**: beside other apps,
   it has their data too.

   ```bash
   docker compose rm -f electric
   docker volume rm dial_electric_data
   ```

5. Set `DIAL_IMAGE` in `.env` to the older version, start it, and restore:

   ```bash
   docker compose up -d --wait app
   ./backup.sh restore <backup>
   ```

Everyone signs in again. When all is well, and no sooner, `dropdb` removes `dial_before_rollback`.

## Moving to another server

Install the same or a newer version there, then restore a backup ([backups.md](backups.md#the-script)). Point the domain at it last. This is
also how Dial gets from a Postgres of its own into a shared one.

## Removing Dial

Beside other apps, stop Dial's two services and drop its slot, or Postgres goes on keeping changes for it:

```bash
docker compose rm --stop --force dial dial-electric
docker compose exec -T postgres psql -U postgres -c "SELECT pg_drop_replication_slot(slot_name) FROM pg_replication_slots WHERE database = 'dial'"
```

Its database and volumes are still there. Take `compose.dial.yaml` out of `COMPOSE_FILE` once you are done, and never run
`docker compose down --volumes`, which deletes every app's data.
