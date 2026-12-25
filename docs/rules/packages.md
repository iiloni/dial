---
paths:
  - "**/package.json"
  - "pnpm-lock.yaml"
  - "pnpm-workspace.yaml"
  - "docker-compose.dev.yml"
---

# Packages and dependencies

- A new workspace package needs its own `node_modules` volume in `docker-compose.dev.yml`,
  or the container will install dependencies into the bind-mounted checkout.
- `pnpm-lock.yaml` was cut down from Bounce's, so versions match the other apps'. When a task brings
  in a dependency a sibling has, take the sibling's version.
- Better Auth needs Throw's `.pnpmfile.mjs`, which drops its optional peers on build tools. Without it
  their native binaries reach the production image, whose build refuses them
  (`scripts/check-deployed-modules.mjs`).
- Do not add a dependency on a sibling's repository, or make a shared package. The apps release
  independently, and share only the files in `foundation.json`.
