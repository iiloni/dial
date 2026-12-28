# The caffeine page: where the code is

The Caffeine tab of Insights and the quick-add, which the Bar's caffeine chip opens too. What a drink is and how it is stored is in
[brews.md](brews.md), and the numbers come from [the engine](engine.md).

Paths are in `apps/web/src`. Start in `components/Caffeine/Caffeine.tsx`.

| File | Has |
| --- | --- |
| `components/Caffeine/` | The tab: today against the limit, the outlook with the curve, the drinks by day, and the sheet that changes one |
| `components/CaffeineCurve/` | The curve with its marks, the readout for a pointer and the arrow keys, and the table for screen readers |
| `components/CaffeineQuickAdd/` | `QuickAddButtons`, `AddDrinkSheet` behind Hold, More and Custom, and `CaffeineQuickAdd`, all of it in one sheet for other pages |
| `components/DrinkFields/`, `components/ServingsStepper/` | The fields both sheets use |
| `lib/caffeineActions.ts` | Adding, changing, removing a drink and bringing it back from the [Trash](brews.md#the-trash), each with its toast and Undo. Every screen goes through these |
| `lib/useCaffeineToday.ts` | The day's total against the limit |
| `lib/caffeineView.ts` | What the page needs besides the engine: drinks by day, the hours of the axis and the table, and a time typed in the bar's zone |
| `lib/caffeineText.ts` | How amounts, times and servings are written |

## Time

- `useToday` renders only when the date changes. `CaffeineOutlook` alone follows the minute, and only while it is on screen
  (`useInView`, `useMinuteWhile`). Pass it nothing that changes with the clock.
- Days, bedtime and typed times are in the bar's zone. `instantOf` turns a typed time into an instant through the engine's `instantAt`,
  which also decides for the hours a clock change skips or repeats.

## The sheets

`EachOpening` mounts a form anew for each opening, so the forms hold plain state. What opens a sheet is an object: the choice or the
drink, and the draft when Undo brings a discarded one back. `AddDrinkSheet` is given that object by the tab, and by `CaffeineQuickAdd`,
which keeps its own.

## Charts

`components/Chart` has the frame, both axes and the table for screen readers, and `lib/chartScale.ts` the scale, the ticks and the path
of a line. They know nothing of caffeine. A chart draws its own marks, as `CaffeineCurve` does.

"Now" goes on a row of its own while it would lie over "Bedtime". `CaffeineCurve` decides that from the width both are drawn with
(`useElementWidth`), since a width guessed from the number of letters is up to a fifth too small for "Now".

## Tests

`Caffeine.test.tsx` has the days around a clock change, a drink before midnight and a bedtime after it. `e2e/caffeine.spec.ts` adds,
changes and undoes drinks offline, folds the phone with a form open, goes through every size, and steps the clock by the minute across
bedtime to see that the names on the curve stay apart.
