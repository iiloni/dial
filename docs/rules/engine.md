---
paths:
  - "packages/shared/src/**"
---

# Shared code and the engine

- `docs/algorithms.md` defines every calculation in `src/engine`, and its worked examples are the tests.
  Change the two together.
- The engine is pure: no clock, storage, locale or randomness. Time, zone and rows are arguments.
- **Each engine module is imported by its own path**, as `@dial/shared/engine/rounding`, and is never
  re-exported from `src/index.ts`. Tasks that run side by side then add files without editing the same
  lines. Everything else in the package is exported from `src/index.ts`, but for tests and
  their helpers (`src/testRandom.ts`).
- A number the page marks **(default)** goes in `engine/defaults.ts`, and nowhere else.
- Round and snap only with `engine/rounding.ts` and `engine/scale.ts`, and only where the page says so.
- Request and response shapes come from this package. Do not redeclare them in an app.
