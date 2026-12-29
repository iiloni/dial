# Dial — agent guide

Dial is a self-hosted, offline-first app for running a home coffee bar: recipes, bags, grind drift and caffeine. It is a
companion to [Catch](https://github.com/iiloni/catch) (notes), [Throw](https://github.com/iiloni/throw) (projects) and
[Bounce](https://github.com/iiloni/bounce) (chores): the same design language and stack, with its own repository,
server, accounts and data. It ships as a web app (installable PWA) and a Capacitor Android app from the same code.

Read `docs/spec.md` before building a feature: it says what the product is and what is out of scope.
Read `docs/data-model.md` before touching a field or a write, and `docs/algorithms.md` before any
calculation. Read `docs/decisions/` before changing architecture. If one of them no longer holds,
update it in the same change rather than working around it.

**If you orchestrate this project** instead of working on one task: at the start and after every compaction, when the
conversation begins with a summary, read `PLAYBOOK.md`, `throw-mcp.md` and your project's file in the `orchestrator`
repository beside this checkout before you do anything else.

## Layout

| Path | What lives there |
| --- | --- |
| `apps/web` | Vite + React SPA, TanStack Router (file routes in `src/routes`), TanStack DB, Tailwind v4 + shadcn/ui. Also the Capacitor config and native Android project. |
| `apps/server` | Hono API on Node. Better Auth, Drizzle (Postgres), Electric shape proxy. Serves the built web app in production. |
| `packages/shared` | Zod schemas, types and pure helpers used by both apps, with the calculations in `src/engine`. Exported as TypeScript source (no build step). |
| `e2e` | Playwright tests that drive the real app against the dev database. |
| `scripts` | Development stacks, worktrees and the CI gate, with their tests. |
| `dial-brand` | The owner's brand package. Never edited by hand. |
| `docs` | `spec.md` (the product), `data-model.md` (fields, who sets them, write rules), `sync.md` (sync, adding a collection), `algorithms.md` (the calculations, with examples), `branding.md`, `decisions/` (short decision records), `rules/` (rules for one area) and `code/` (where each feature's code is). |

V1 is being built. Each shadcn/ui part comes with the task that needs it.

## Rules for one area

**Before you change anything under a path below, read its rules file in `docs/rules/`**, whichever
agent you are. A path can have several. The maps in `docs/code/` say where a feature's code is.
A change that brings in the first code of an area adds its rules file and row here.

| Area | Paths | Rules in `docs/rules/` | Maps in `docs/code/` |
| --- | --- | --- | --- |
| Artwork, accent colors | `dial-brand`, `apps/web/public`, Android's launcher and splash images | `branding.md` | |
| Web interface | `apps/web/src` | `web-ui.md` | `app-shell.md`, `bar.md`, `brew-logger.md`, `brew-timer.md`, `settings.md` |
| Android app | `apps/web/android`, `capacitor.config.ts`, the native helpers in `apps/web/src/lib` | `android.md` | |
| Server, database | `apps/server` | `server.md` | |
| Accounts, the hidden bar | sign-in, users, invites and accounts in `apps/server` and `apps/web` | `accounts.md` | `accounts.md` |
| Gear, the cellar | grinders, brewers, coffees, bags and portions in both apps and `packages/shared` | `cellar.md` | `cellar.md` |
| Brews, caffeine | brews and caffeine entries in both apps and `packages/shared` | `brews.md` | `brews.md`, `caffeine.md`, `drift.md` |
| Server backups | `apps/server/src/backups`, the Backups page, `scripts/backup.sh` | `backups.md` | `backups.md` |
| Sync, offline | the lib and routes folders of both apps, `sw.ts`, `patches`, `packages/shared` | `sync.md` | `sync.md` |
| Shared code, the engine | `packages/shared` | `engine.md` | `engine.md` |
| E2E tests | `e2e`, `playwright.config.ts` | `e2e.md` | |
| Packages, dependencies | `package.json`, lockfile | `packages.md` | |
| CI, releases, deployment | `.github/workflows`, their scripts, `deploy`, the production Compose file | `workflows.md` | |
| Files shared with the other apps | `foundation.json` and the files it lists | `shared-files.md` | |

Claude Code also loads these files by itself when it reads a matching file, through the
`.claude/rules` symlink and each file's `paths:`, but not when a shell command does.

## Names

| What | Value |
| --- | --- |
| Packages | `@dial/*` |
| Environment variables | `DIAL_*` (names shared with other tools, such as `BETTER_AUTH_URL`, stay) |
| Compose projects | `dial` in production, `dial_<branch>_<hash>` per worktree; the pnpm store volume is `dial-pnpm-store` |
| Development ports | 12080 to 16000, one per worktree; 32080 to 32759 for `e2e-production` |
| Production port | 3300 |
| Protocol header | `X-Dial-Protocol`, protocol 1 |
| Release channels | `stable`, `preview`, `dev` (`DIAL_CHANNEL`; unset is `dev`) |
| Android application ID | `org.iloni.dial`, plus `.preview` and `.dev` on those channels |

Bounce uses ports 16080 to 20000 and 3200, Throw 20080 to 24000 and 3100, and Catch 24080 to 28000
and 3000. The four share no Compose project, volume or pnpm store. Keep it that way when adding a name.

## Commands

Development runs in Docker, one isolated stack per Git worktree (see `WORKTREES.md`).
Always go through `./scripts/dev.sh` from the checkout you are working in; it targets that
checkout's stack. Never hard-code container or project names.

- `./scripts/dev.sh up`: start this worktree's stack and print its URL. Hot reload is on.
- `./scripts/dev.sh check`: lint, typecheck, unit tests, build. **Must pass before you finish.**
- `./scripts/dev.sh e2e <file> [--grep <pattern>]`: targeted Playwright tests on the dev server. `e2e-production` runs them on a production build, as CI does.
- `node scripts/start-e2e.ts --ref <pushed branch> -f specs=<file> [-f repeat=20]`: long or repeated Playwright runs, on GitHub instead of this machine (`docs/ci.md`, "Chosen E2E tests"). Repeats can wait an hour for room: run them in the background.
- `./scripts/dev.sh android --target <device>` (host): install Dial Dev (`docs/android.md`). Agents always name an emulator they started, never a phone.
- `./scripts/dev.sh generate`: create a migration after editing `apps/server/src/db/schema.ts`.
- `./scripts/dev.sh production-smoke`: a disposable production build: boot, migration, offline use, restore.
- `./scripts/dev.sh backup <command>`: back up or restore this worktree's database (`docs/backups.md`).
- `./scripts/dev.sh logs app`, `psql`, `shell`, `seed`, `reset -y`, `down`: see
  `./scripts/dev.sh help`.
- `pnpm format` (host): apply Biome formatting and import sorting.

## Conventions

- This repository is public. Keep secrets, private hostnames, personal details and production URLs
  out of it, including commits and PR text.
- Use Conventional Commits: `<type>(<optional scope>): <description>`, for example
  `feat(brews): add drink styles` or `fix(sync): retry interrupted writes`.
  Use `!` or a `BREAKING CHANGE:` footer for breaking changes.
- End every commit message with a `Co-Authored-By:` line naming the agent that made it, whichever
  one you are. The `main` ruleset can hold back a PR without it.
- TypeScript strict everywhere. No `any`; validate unknown data with Zod.
- Request and response shapes come from `packages/shared`. Do not redeclare them in an app.
- Keep comments for the *why*; do not narrate the code.
- Clients read synced collections and write through the actions in `apps/web/src/lib`, which queue in
  an outbox. Every write is safe to replay. An edit always changes a synced column and answers its
  `txid`; `{ txid: null }` is only for a create that adds nothing or a delete that finds nothing.
  The last write wins per field. Every row belongs to a bar, which the server reads from the user's
  membership: requests never carry a bar id.
- Only `packages/shared/src/engine` does the calculations in `docs/algorithms.md`, for the device and
  the server. The worked examples there are its tests.
- Cards stay neutral, with no user-chosen colors. Numbers use tabular numerals.
- Much of what Dial needs exists in the siblings. Copy a piece when a task needs it, at the same path,
  under Dial's names. **Take the newest version of each file**: they differ, and Throw is usually ahead,
  except for sync, which starts from Bounce (ADR 0001). `node tools/port-check.ts` in the foundation
  checkout lists fixes a sibling may lack. Never depend on a sibling's repository.

## What the owner's words mean

| The owner says | You do |
| --- | --- |
| "approved" or "merge" | Mark the PR ready, add `merge on pass` and merge once CI passes. No review first. |
| "review" | Request one repo-level AI review (the `ai review` label, cubic), deal with its findings and report back. Do not merge. |
| "review and merge" | The same review, then merge without asking again, unless a fix changes the look or behavior the owner approved. |
| "/code-review" | Run Claude's `/code-review`, never the repo-level review in its place, or the other way round. In Codex, this is its own `codex review --base origin/main --effort high`. Antigravity has no built-in review, so there a Claude reviewer runs it, through T3's `delegate_task`. With "and merge", as above. |

- Changes the owner names in the same message come first. If it isn't clear whether "approved"
  means the PR or only one detail of it, ask.
- "Let me review it" is not a request for an AI review.

## Pull requests and CI

`docs/ci.md` has the whole process, the labels and the merge commands.

- New features and fixes go through a draft PR targeting `main` unless the user explicitly asks for something else.
  Questions need no PR. Reuse the branch's PR if it has one, and link it in progress updates.
- Work in the assigned checkout. If it is on `main`, create a feature branch there. Rename a
  placeholder branch (`t3/<id>`) to `<type>/<short-description>` before opening the PR.
- Assign the PR to its author (`--assignee @me`) and add the few existing labels that fit:
  `enhancement`, `bug`, `documentation`, `accessibility`, `maintenance`. Do not create labels.
- Give it a Conventional Commit title and fill `.github/pull_request_template.md` for a reviewer
  who has not seen the conversation. Update both when the scope changes.
- Run targeted E2E for what you changed, not the full suite. For a sweeping change (shared
  navigation, sync, test infrastructure), or when the user asks, add `run e2e` to run it on
  GitHub, and remove it once finished if later commits don't need it. It never permits merging.
- Without `merge on pass`, a PR reports `checks before approval`, which is red only when something
  failed, and GitHub blocks the merge because the required `validation` check never reported.
  `merge on pass` means functionality and design are approved and authorizes merging
  once required checks pass. Never add it without that approval.
- A change confined to documentation skips E2E but still needs `merge on pass`.
- Once approved: run `./scripts/dev.sh down`, mark the PR ready, add the label, and watch the latest commit's checks.
  Fix failures with the label left on. If a fix changes the approved functionality or design, disable auto-merge, return
  the PR to draft, remove the label and ask again.
- When `validation` passes, look at what reached `main` since you last took it in. If none of it
  touches your files or behavior, squash-merge as it is; otherwise merge `main` in, check how
  the two combine and push. Do not update a branch only because `main` moved.
- The task ends when the PR is merged, local `main` is updated and the worktree is cleaned up. Do not watch `main`
  afterwards. Report a failure that comes from `main`; do not fix it in an unrelated PR.

## Reviews

- **`/code-review high`, or your agent's form of it above, has a standing approval.** Run it once,
  without asking, before handing over a draft that changes sign-in, sessions, permissions or
  secrets; the database schema or migrations; sync, offline storage or the outbox; or CI and
  release workflows or the scripts they run. Documentation and test-only changes don't count. It
  never approves the merge, and a second pass needs the owner to ask.
- **The repo-level AI review (cubic) runs only when the owner asks**, every pass of it, an
  incremental one included. Its quota is very small: never apply `ai review` or post a
  `@cubic-dev-ai` request otherwise. `docs/ai-reviews.md` says when to recommend one and how to
  handle its findings. A review the owner asked for must finish before the merge.

## Working in parallel

- Work in the checkout or worktree you are started in. Do not create or switch to another
  worktree unless the user explicitly asks.
- Only one agent should change the database schema at a time (Drizzle migrations are
  numbered; see `WORKTREES.md`).
- To merge a worktree into `main`, squash-merge its GitHub PR after the required checks pass, then
  fast-forward the primary checkout's `main` from its configured upstream, after checking its
  working tree. Never force-push `main` or bypass its required PR/check rules.
- When your work is committed and merged, finish with `./scripts/worktree.sh self-remove -y`
  from inside the worktree. It refuses to delete uncommitted work.

## Shared files

`foundation.json` lists the files kept the same in Catch, Throw, Bounce and Dial. `check` and CI
fail when one was edited only here. `docs/rules/shared-files.md` says how to change one.

## Shipping and operating

Read `docs/releases.md`, `docs/deployment.md` and `docs/backups.md` before changing releases or production operations.
The owner chose an operator-owned combined Compose directory with separate app databases/Electric instances and
decoupled image updates. Never remove the shared Postgres volume to roll back Dial. Publishing releases, pushing tags,
creating repository secrets and changing repository settings each require specific owner approval. Collect credentials
only through private secret entry, never chat; never commit signing keys.

## Keeping this file small

Every session loads this file, so it changes only when a rule for every task does. `check` fails
above 200 lines or 16 KB. A rule for one area goes in `docs/rules/`, a feature's description
in `docs/code/` with the change that needs it, and a procedure in its page in `docs/`. Nothing an agent
needs may live only in one agent's folder. Don't nest `AGENTS.md` files: Codex and Antigravity miss them.
