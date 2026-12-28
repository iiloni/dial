---
paths:
  - ".github/workflows/**"
  - "scripts/release.sh"
  - "scripts/release.ts"
  - "scripts/tag-release.ts"
  - "scripts/require-release-tag.sh"
  - "scripts/release-workflows.test.ts"
  - "scripts/update.sh"
  - "deploy/**"
  - "docker-compose.yml"
  - "scripts/changelog.ts"
  - "scripts/change-scope.ts"
  - "scripts/ci-*.sh"
  - "scripts/*-e2e.ts"
  - "scripts/pr-ci-reuse.ts"
  - "scripts/repeat-failures.ts"
  - "scripts/retry-docker-hub.sh"
  - "scripts/wait-for-ci.ts"
---

# CI and releases

- Read [docs/ci.md](../ci.md) before changing CI, [docs/releases.md](../releases.md) before changing a release workflow, and
  [docs/deployment.md](../deployment.md) before changing what an operator copies: the Compose files, `update.sh` and `backup.sh`.
- Only an approved PR, a merge group or a commit already on `main` may get a passing **`validation`**. The
  name of the `gate` job in `ci.yml` decides that, and `scripts/ci-validation.test.ts` covers every case. Never set
  `BEFORE_APPROVAL` on a job that can be named `validation`, and never let a job of that name be skipped.
- Jobs keep their names: the CI reuse scripts look for `check`, `android build`, `e2e (desktop)`,
  `e2e (android)` and `validation`. A shard count can change freely.
- The `schedule` in `ci.yml` is the switch that makes a merge run only `check` and that ties releases to the full runs on `main`
  (`docs/ci.md`, "Full runs on `main`"). A step there that runs browser tests writes a JSON report of its own name to `e2e-report`,
  or `repeat failures` never repeats what failed in it.
- The `schedule` also lets a PR run less: `change-scope.ts` lists what only `check` tests and which helpers run only their specs. A script
  that the stack, the app or the browser tests use never goes on that list. `scripts/smaller-plan.test.ts` covers the rules.
- A PR goes without `android build` when `needsAndroid` there finds nothing that job uses (`docs/ci.md`, "Native Android build"). A script
  that the job starts has to be added to `androidSetup`, in foundation.
- Publishing anything, running a release workflow, pushing tags, creating repository secrets or
  variables and changing repository settings each need the owner's specific approval.
- `release.yml` keeps its name: Android version codes count its runs. No job output may contain "dial", or GitHub drops it as part of a
  secret. Every workflow that tags or publishes checks `RELEASES_ENABLED` first, and none starts from a pull request or `main`.
- `docker-compose.yml` and `deploy/shared/compose.dial.yaml` run the same app: a new setting or image version goes into both.
- `ci.yml` and `e2e.yml` build the image for browser tests with `E2E_SOURCE=1`, which no release may set. Every browser step says
  `DIAL_STACK: production` (`docs/ci.md`, "The production build"). `scripts/e2e-workflow.test.ts` checks both.
- `e2e.yml` runs chosen tests by hand. It is no part of CI: it writes no cache, and no job of it takes a name from `ci.yml`.
  Its `WORKERS` is the `--workers` of the shards there. `scripts/e2e-workflow.test.ts` checks all of this.
- Several of these scripts are shared with the other apps (`shared-files.md` here).
