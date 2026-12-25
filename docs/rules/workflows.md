---
paths:
  - ".github/workflows/**"
  - "scripts/release.sh"
  - "scripts/release.ts"
  - "scripts/changelog.ts"
  - "scripts/change-scope.ts"
  - "scripts/ci-*.sh"
  - "scripts/pr-ci-reuse.ts"
  - "scripts/wait-for-ci.ts"
---

# CI and releases

- Read [docs/ci.md](../ci.md) before changing CI.
- Only an approved PR, a merge group or a commit already on `main` may get a passing **`validation`**. The
  name of the `gate` job in `ci.yml` decides that, and `scripts/ci-validation.test.ts` covers every case. Never set
  `BEFORE_APPROVAL` on a job that can be named `validation`, and never let a job of that name be skipped.
- Jobs keep their names: the CI reuse scripts look for `check`, `android build`, `e2e (desktop)`,
  `e2e (android)` and `validation`. A shard count can change freely.
- Publishing anything, running a release workflow, pushing tags, creating repository secrets or
  variables and changing repository settings each need the owner's specific approval.
- Several of these scripts are shared with the other apps (`shared-files.md` here).
