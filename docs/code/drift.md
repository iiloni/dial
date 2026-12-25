# The drift chart: where the code is

How a coffee's grind moves as its beans age: the Drift tab of Insights, in Streamlined. What it shows is in
[the spec](../spec.md#drift), and the numbers are the [engine's](engine.md): `burrHistory`, `effectiveAge`, `trendLines` and `driftOf`.
Paths are in `apps/web/src`.

Start in `lib/driftView.ts`. It is pure, and works in three steps so that turning a bag off does not work out every age again:

| Step | Gives | Again when |
| --- | --- | --- |
| `driftSubject` | The coffee, grinder and archetype on show, what else could be, its brews, and how many are left out and why | Rows change, or one of the three is picked |
| `driftMarks` | Each brew at its age and adjusted grind | The subject, the grinder's log or a portion changes |
| `driftView` | The marks, events and lines left by the other filters, and what there is to choose from | Anything is picked |

| File | Has |
| --- | --- |
| `lib/useDrift.ts` | The three steps over the synced rows |
| `lib/driftChoice.ts` | What is picked, in a store: it outlives a look at another tab, and not a reload. `useOpenDrift()` opens the chart on a coffee from anywhere |
| `lib/driftText.ts`, `lib/brewText.ts` | The chart in words, and a brew's grind, recipe and time in words for any page |
| `components/Drift` | The tab: the coffee picker, the filters, the bags, the legend and what an empty chart says. `DriftLink` is the row in a coffee's view |
| `components/DriftChart` | The chart. `chartLayout.ts` places the axes, with finer at the top, and `readings.ts` the marks, and finds those near a point |

- **A choice is a wish.** Any filter also keeps the coffee and grinder it was picked for. `driftChoice` can name a coffee, burrs or a bag that is no longer there. Each step falls back to what the chart opens on, so nothing
  has to be cleaned up when rows change.
- **What takes the pointer is not what takes the focus.** The focus and the arrow keys go to a `role="slider"`. The layer over it that is tapped and hovered is
  hidden from screen readers, so that a swipe between pages can start on the chart. The table has every brew for a screen reader.
- **Reading a mark does not draw the chart again.** `Drawing` is memoized: give it nothing that changes as the pointer moves.
- `tasteGlyph` (`components/TasteMark`) draws a taste inside any SVG.

`e2e/drift.spec.ts` reads the chart by touch, mouse and keyboard, and folds it.
