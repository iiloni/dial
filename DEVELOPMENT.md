# Developing Dial

This guide is for people changing Dial's code. It covers the development environment,
tests and how changes reach `main`. For the conventions the code
follows, read [AGENTS.md](AGENTS.md); for where each feature's code is,
[the code maps](docs/code/README.md).

## What you need

- Docker with Compose 2.24.4 or newer, which runs the app, Postgres and Electric.
- Node 24 and pnpm (`corepack enable`) on the host, for end-to-end tests and editor support.

## Start the app

```bash
./scripts/dev.sh up
```

This builds and starts a stack for this checkout and prints its URL. Hot reload is on. The
stack comes with two accounts:

| Email | Password | |
| --- | --- | --- |
| `admin@example.com` | `adminadmin` | The admin, who can manage users and invites |
| `user@example.com` | `userpassword` | An account in another time zone |

The sign-in page fills in the first one in development. After signing in, the start page is a placeholder
until the app has its shell.

Each Git worktree gets its own stack with its own database and port, so several branches can
run side by side. See [WORKTREES.md](WORKTREES.md).

`./scripts/dev.sh help` lists every command, including `logs`, `psql`, `shell`, `seed` and
`reset`.

## Check your changes

```bash
./scripts/dev.sh check   # lint, typecheck, unit tests, build
pnpm format              # apply formatting and import sorting
```

`check` must pass before a change is finished. `./scripts/dev.sh production-smoke` builds the
production image and checks that it boots, migrates and serves the app, in a temporary Compose
project it then removes.

`./scripts/dev.sh test` runs the unit tests inside the stack, with the integration tests that need
Postgres.

### End-to-end tests

Playwright runs on the host against this checkout's stack. Set it up once:

```bash
pnpm install
pnpm exec playwright install chromium
```

Then run the specs your change affects:

```bash
./scripts/dev.sh e2e e2e/app.spec.ts
./scripts/dev.sh e2e e2e/app.spec.ts --grep "reaches the server"
```

Specs run in Firefox as well with `E2E_FIREFOX=1` and `--project=firefox`, after
`pnpm exec playwright install firefox`.

The full suite runs in CI before a merge, so it is not a routine local check. With
`flock` installed, runs take turns with other worktrees and the companion apps on the machine.

## The Android app

`./scripts/dev.sh android` installs Dial Dev on a connected phone or emulator.
[docs/android.md](docs/android.md) has what it needs and what to check.

## Pull requests

Changes go through a draft pull request against `main`. Commits and PR titles use
[Conventional Commits](https://www.conventionalcommits.org/).

[Pull requests and CI](docs/ci.md) explains the labels that request the full test suite and
approve a merge, and the checks a PR must pass. [AI code review](docs/ai-reviews.md) covers
the optional review.

## Build the production image

```bash
cp .env.example .env   # then fill it in and uncomment COMPOSE_FILE
docker compose up -d --build --wait
```

It serves on port 3300 by default. [Running a server](docs/deployment.md) uses a published image instead. A checkout's build is
on the `dev` channel unless `DIAL_CHANNEL` in `.env` names `stable` or `preview`.
