# The engine

`packages/shared/src/engine` has the calculations of [algorithms.md](../algorithms.md), one file for each part of
that page. Each is imported by its own path.

| File | Has | Built on |
| --- | --- | --- |
| `days.ts` | `localDay`, `localDate`, `daysSinceOpened`, and `Instant`, which takes a row's text or a `Date` | |
| `age.ts` | `effectiveAge`, and `beanAge` with its working. `shownLot`, `brewLot` and `firstOpenPortion` pick the lot | `days` |
| `freshness.ts` | `freshness`, `freshnessBadge` | |
| `burrs.ts` | `burrHistory`, which prepares a grinder's events for many readings, and `stitch` for one | `days` |
| `trend.ts` | `fitTrend`, the one least-squares line, and `trendLines` for the drift chart | |
| `predictor.ts` | `predictGrind` | `burrs`, `trend`, `scale` |
| `cost.ts` | `doseCost`, `costPerCup` | |
| `rounding.ts`, `scale.ts` | `roundTo`, `fix6`, `snap` | |
| `defaults.ts` | Every number the page marks **(default)** | |

- An age needs the lot, so a caller asks for it first: `shownLot(bag.status, portions)` for a bag, `brewLot(brew, portions)`
  for a brew. `portions` are that bag's alone. Nothing checks it, since a portion here has no bag id.
- `predictGrind` takes brews that already carry their coffee's fields and their age. The caller joins them.
- The fixed lists (archetypes, tastes and so on) are in `packages/shared/src/lists.ts`, outside the engine.
- `packages/shared/src/testRandom.ts` gives the tests their random inputs, from a fixed seed.
