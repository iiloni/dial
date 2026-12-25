# The engine

`packages/shared/src/engine` has the calculations of [algorithms.md](../algorithms.md), one file for each part of
that page. Each is imported by its own path.

| File | Has | Built on |
| --- | --- | --- |
| `days.ts` | `localDay` and its inverse `instantAt`, `localDate`, `daysSinceOpened`, and `Instant`, which takes a row's text or a `Date` | |
| `age.ts` | `effectiveAge`, and `beanAge` with its working. `shownLot`, `brewLot` and `firstOpenPortion` pick the lot | `days` |
| `freshness.ts` | `freshness`, `freshnessBadge` | |
| `burrs.ts` | `burrHistory`, which prepares a grinder's events for many readings, and `stitch` for one | `days` |
| `trend.ts` | `fitTrend`, the one least-squares line, `trendLines` for the drift chart, and `driftOf`, what one of them says in words | `scale` |
| `predictor.ts` | `predictGrind` | `burrs`, `trend`, `scale` |
| `cost.ts` | `doseCost`, `costPerCup` | |
| `session.ts` | `brewSession`, the shots of a session, `earlierBrews`, those a brew leads back through, and `grindChange` from one shot to the next | `days`, `burrs` |
| `guided.ts` | `diagnose` and its schema, `guidedText`, and what goes in and comes after: `previousShot`, `sessionBasket`, `needsAnswer`, `nextGuidedStep`, `withValue`, `manualGrind` | `burrs`, `scale`, `session` |
| `history.ts` | `brewHistory`, which makes every brew ready for many questions: the last of a bag or brewer, `previousShot`, and `startingGrind`, the predictor with its brews joined | `age`, `burrs`, `predictor` |
| `nextBrew.ts` | `nextBrew`, what a new brew starts from | `history`, `guided`, `age` |
| `caffeine.ts` | `estimateCaffeine`, `activeMg`, `bedtimeProjection`, `caffeineDay`, `caffeineCurve` | `days` |
| `rounding.ts`, `scale.ts` | `roundTo`, `fix6`, `snap`, `turnGrind`, `turnBetween` | |
| `defaults.ts` | Every number the page marks **(default)**, and the spec's starting recipes | |

- An age needs the lot, so a caller asks for it first: `shownLot(bag.status, portions)` for a bag, `brewLot(brew, portions)`
  for a brew. `portions` are that bag's alone. Nothing checks it, since a portion here has no bag id.
- To judge a shot: `previousShot(brew, brews, events)`, with the Burr & Zero Log, and `sessionBasket(brewer, brewSession(brew, brews))`, go into `diagnose`. Its result is
  stored with `guidedAccepted: true` unless `needsAnswer` says otherwise, and through `withValue` when the user changed the value. The next brew's step is `nextGuidedStep` of the brew before it.
- `now` for the caffeine functions must not be older than the drink just logged, which would count for nothing yet.
- `predictGrind` takes brews that already carry their coffee's fields and their age. `brewHistory(rows).startingGrind(…)` joins them; use it when the grinder or feeding of a new brew changes.
- `days.ts` keeps a zone's offset for each day, because asking the calendar is slow and thousands of brews have an age. A day on which the clocks change is still asked.
- The fixed lists (archetypes, tastes and so on) are in `packages/shared/src/lists.ts`, outside the engine.
- `packages/shared/src/testRandom.ts` gives the tests their random inputs, from a fixed seed.
