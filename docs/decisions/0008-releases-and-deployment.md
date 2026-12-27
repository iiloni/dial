# 0008: Releases, the app's updater and deployment

Status: accepted (2026-12-25)

## Context

The owner releases Catch, Throw and Bounce the same way, and runs them in one Compose directory of their own. They asked for the preparation
only: signing keys, secrets and the first release are theirs.

## Decisions

- **The family's pipeline, from Bounce.** It is Throw's with fixes: the switch takes only `true`, and nothing is published once a tag has moved.
  One job builds the image for both processors, as in Throw and Bounce. The app is compiled once on the builder's own; only installing the
  runtime is emulated. Catch builds on two runners, which is faster and has more parts to fail.
- **Off until switched on.** `RELEASES_ENABLED` guards all three workflows, so merging them publishes nothing.
- **The Android app updates to its server's release**, not to the newest one: an app ahead of its server could not sync. It asks Android to install
  it and never does so silently. It takes nothing from the server but a version, so a server cannot make it install another file.
- **An update is offered once per release**, and a required one at every start. The siblings also mark Settings with a dot and list the channel's
  releases there. Dial links to GitHub's list.
- **A shared Postgres is an addition, not a new stack.** The owner's directory exists. `compose.dial.yaml` goes on top of whatever Compose file is
  there, and a one-time service makes the database, so no app's file or repository has to know the others. Dial's user is no superuser and owns
  only its own database.
- **A release needs a full test run** (2026-12-27). `main` runs the [full suite every 4 hours](../ci.md#full-runs-on-main), not after each
  merge, as in Throw. A pull request that ran only part of the suite no longer counts for a release, because the commit before it may only
  have been checked. While the last full run on `main` is red, only that commit or a later one can be released.
- **Going back renames the database** instead of deleting a volume. That is the same for both kinds of deployment, cannot touch another app, and can
  be undone. It is a list of steps and not a script, because it loses what was logged since and somebody should read that first.

## Consequences

- Apps that share a Postgres share its outages, its disk and its replication slots. Dial's Electric must not stay stopped.
- Losing the signing key ends updates for every installed app.
- Version codes follow the Release workflow's run number, so `release.yml` keeps its name.
