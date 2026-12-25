# 0006: Shared files come from foundation

Status: accepted (2026-12-23, owner decision)

## Context

Catch, Throw and Bounce copied each other's platform code and ported fixes by hand. A comparison on 2026-12-23 found 16 fixes that had
reached some of the apps that need them but not all. Dial would have been the fourth copy.

## Decision

Files that should be the same in every app live in [`iiloni/foundation`](https://github.com/iiloni/foundation). Dial commits its own copies at
their usual paths, and has done so since its first commit, so it never had a version of its own. `foundation.json` records the commit they
came from and a hash of each. `scripts/foundation.ts` syncs them, fails `check` when one was edited only here, and carries such edits back.

- **Copies, not a package.** A build, a release or an old checkout needs nothing from foundation, and a shared change reaches Dial only
  through a PR that passes Dial's own CI.
- **Sync PRs have a standing approval.** They merge when CI passes. The change itself was approved in foundation, with every affected app
  named.
- **Dial takes all 19 files offered**: the test queue, worktree process handling, the changelog, the CI scripts, the E2E page fixtures, the
  motion presets, the base styles, and Android's haptics and resume repaint. Product code, schemas, authentication, signing and workflow files
  stay in Dial.
- A file can leave at any time, for good or for one urgent fix, by listing it under `forks` with a reason.

Shared text calls an app's records by its own word. Dial's is **brews**.

## Consequences

- One fix to a shared file is one approval, then one automatic PR per app.
- A mistake in a shared file reaches every app that takes it. Each app's CI is the guard, so a shared file needs tests that run in the apps.
- Code that is not shared is still ported by hand. Foundation's `tools/port-check.ts` lists fixes whose file also exists in a sibling.
- CI needs to reach GitHub to compare `foundation.json` with foundation. A local `check` does not.
