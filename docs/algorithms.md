# Algorithms

Status: accepted (2026-12-25).

The calculations in `packages/shared/src/engine/`, exactly enough to test. They are pure functions: they read no
clock, no storage and no locale, and take the time, the bar's zone and the rows as arguments. The device and
the server run the same code. The reasons are in [ADR 0004](decisions/0004-brew-engine-and-age.md), and the
fields in [data-model.md](data-model.md). Numbers marked **(default)** were not decided by the owner; keep them
as named constants in one file.

Examples use the zone `America/New_York` and give instants in local time. Compare results in tests to 4
decimals.

## Rounding

`roundTo(x, d)` rounds half up. It first removes floating-point noise, so 4.35 on a 0.1 scale rounds up as it
does on paper: `floor(fix6(x × 10^d) + 0.5) / 10^d`, where `fix6(x)` is `Number(x.toFixed(6))`.
`roundTo(1.005, 2)` is 1.01.

Nothing is rounded between steps, only where this page says so.

## Days

`localDay(instant, zone)` turns an instant into a number of days: the calendar date in the zone as a day number,
plus the local time of day as a fraction. 08:00 on 2026-12-16 is that date's number + 0.3333. A date alone is its
day number, which is its midnight.

Ages are differences between these numbers, so a change to or from daylight saving time never moves an age by an
hour, and the whole part of an unfrozen age is always the difference between the two dates. In the one hour a year that the
clocks repeat, local time goes back, and an age with it, by up to an hour.

- Roasted 2026-10-25, at 2026-11-08 00:30 (clocks went back in between): 14.0208.
- Roasted 2026-03-01, at 2026-03-15 00:30: 14.0208.

`instantAt(day, zone)` is the other way round: the instant at which a clock in the zone shows that day number. A time that
the clocks repeat is the first of the two, and one that they skip is the moment they jump. In New York 01:30 on 2026-11-01 is
05:30 UTC, not 06:30, and 02:30 on 2026-03-08 is 07:00 UTC, when 02:00 became 03:00. A day starts at `instantAt` of its date.

### Days since opened

The date of the instant minus `openedDate`, in whole days, at least 0. Null when the bag has not been opened. Time
in the freezer counts.

## Effective bean age

Beans in the freezer age at 0.08 of the normal rate:

```
effective age = unfrozen days + 0.08 × frozen days
              = elapsed − 0.92 × F
```

`elapsed` is the days since `roastDate`, at least 0. `F` is how many of them the beans in question spent frozen. It
is null for a bag without a `roastDate`.

`effectiveAge({ roastDate, portions, at, zone, lot })` works for one **lot**: `counter`, or the id of a portion.
All beans of a bag share a roast date, so the lots differ only in `F`:

1. Every portion has a start `s = max(roast, frozenAt)` and, once thawed, an end `e = max(s, thawedAt)`, as day
   numbers. Everything is looked at as of `T = max(roast, at)`, and what happened after `T` is ignored. Which of two events
   came first is always read from their instants, not their day numbers, which go back in the hour that repeats. `F` is at
   most `elapsed`.
2. A **portion** had the counter's `F` when it was frozen, and gains a day per day since:
   `F(portion, t) = F(counter, s) + (min(t, e) − s)`. Before `s` it is the counter's.
3. The **counter** starts at 0. A thawed portion mixes into it by weight. In the order of `e`, then `id`, for every
   portion with `s < e ≤ t`: `F ← F + thawShare × (F(portion, e) − F)`. A portion with `s = e`, such as one thawed
   before the roast date, changes nothing.

A `lot` that names no portion of the bag is the counter.

Freezing part of a bag therefore changes nothing for the counter; thawing it does. Freezing and thawing the whole
bag has a `thawShare` of 1, so the counter takes over the portion's age. Overlapping portions are separate beans and
are never added together. An age never falls as time passes, except the counter's at the moment a portion that is
younger is mixed in.

**Example A: the whole bag.** Roasted 2026-11-01. All of it frozen 2026-11-11 00:00 and thawed 2026-12-11 00:00
(`thawShare` 1).

| At | Elapsed | F | Effective age |
| --- | --- | --- | --- |
| 2026-11-08 08:00 | 7.3333 | 0 | 7.3333 |
| 2026-11-21 00:00, the portion | 20 | 10 | 10 + 0.08 × 10 = **10.8** |
| 2026-12-16 08:00 | 45.3333 | 30 | 15.3333 + 0.08 × 30 = **17.7333** |

**Example B: part of a bag.** Roasted 2026-11-01, with one portion frozen 2026-11-11 00:00.

| At | Lot | F | Effective age |
| --- | --- | --- | --- |
| 2026-12-01 00:00, before thawing | Counter | 0 | 30 |
| | Portion | 20 | 11.6 |
| Then 100 g is thawed beside 25 g: `thawShare` 0.8 | Counter | 0.8 × 20 = 16 | **15.28**, which is 0.2 × 30 + 0.8 × 11.6 |
| 2026-12-05 00:00 | Counter | 16 | 19.28 |

**Example C: frozen again.** As B, and then the whole bag frozen 2026-12-05 00:00 and thawed 2026-12-15 00:00. At
that moment F = 16 + 10 = 26, and the age is 44 − 0.92 × 26 = **20.08**.

**Example D: two portions of one freeze.** Roasted 2026-11-01 and all frozen 2026-11-11 00:00 as two portions. One is
thawed 2026-12-01 00:00 (`thawShare` 1) and the other 2026-12-11 00:00 (`thawShare` 0.5). At 2026-12-11 00:00
F = 20 + 0.5 × (30 − 20) = 25, not 50, and the age is 40 − 0.92 × 25 = **17**.

**Which age is shown.** A bag shows its counter's age. A bag whose `status` is `frozen` shows that of its open portion
with beans in it that has the earliest `frozenAt`, then `id`. A brew's age is that of
[its source](data-model.md#which-balance-a-brew-takes-from) at `brewedAt`: for a `groundFrozen` brew with a portion,
the portion's, also when that has been thawed since. If it had been thawed by `brewedAt`, its beans were on the counter, and
the brew's age is the counter's. Badges show `fix6(age)` rounded down to whole days, details with 1
decimal.

## Freshness

`freshness(age, coffee)` compares `fix6(age)` with the peak window. The coffee's own `peakStartDays` and
`peakEndDays` win over its roast level's **(default)**:

| Roast level | Peak starts | Peak ends |
| --- | --- | --- |
| `light` | 14 | 45 |
| `medium_light` | 10 | 40 |
| `medium`, or not known | 7 | 30 |
| `medium_dark` | 5 | 25 |
| `dark` | 3 | 20 |

Without an age there is no phase: null. Below the start is `resting`, from the start to the end, both included, is `peak`, and after it `aging`. For a medium
roast: 6.99 is resting, 7 and 30 are peak, and 30.01 is aging.

**The badge** is the first that applies: `Frozen` for a bag whose status is `frozen`; the phase when it has an age;
`Opened 5d` when it is undated and opened; `No roast date`.

## Burr baselines and zero offsets

A grinder's **baseline** is the time between two `swap_burrs` events. Brew and event are in the same baseline when the
same number of swaps have an `occurredAt` at or before them. A brew at the very moment of an event comes after it.

`stitch(brew, events)` translates a reading onto the last zero point of the brew's own baseline:

```
adjusted = roundTo(raw + Σ zeroOffsetDelta, 2)
```

over the `adjust_zero` events of that baseline with `brewedAt < occurredAt`. A null delta counts as 0, and the events of other
grinders are ignored. Raw values are never changed, and both are returned as `{ raw, adjusted, baseline }`. The current baseline is the one with every swap.
A reading is never translated across a swap.

**Example.** Zero adjusted by +1.5 on Nov 5 12:00, burrs swapped on Nov 20, zero adjusted by −0.4 on Dec 1, by +0.2 on
Dec 10, and by an unknown amount on Dec 12.

| Brewed | Raw | Baseline | Adjusted |
| --- | --- | --- | --- |
| Nov 1 | 10 | 0 | 11.5 |
| Nov 5 12:00, the moment of the adjustment | 10 | 0 | 10 |
| Nov 25 | 4.3 | 1, current | 4.1 |
| Dec 5 | 4.3 | 1 | 4.5 |
| Dec 15 | 4.3 | 1 | 4.3 |

## Snapping to a grinder

`snap(value, grinder)` gives the nearest setting the grinder has:
`k = roundTo((value − scaleMin) / scaleStep, 0)`, kept between 0 and
`floor(fix6((scaleMax − scaleMin) / scaleStep))`, and the result is `roundTo(scaleMin + k × scaleStep, 2)`.

On a scale of 0 to 10 by 0.1: 4.35 → 4.4, 4.349 → 4.3, 12 → 10, −1 → 0. On 1 to 10 by 0.4, whose last setting is 9.8,
9.9 → 9.8.

**Finer** is down one step for `lower_is_finer` and up one for `higher_is_finer`.

## Starting-grind predictor

`predictGrind({ target, grinder, events, brews })` recommends a setting for a bag and brewer. `target` has the coffee
(`coffeeId`, `roaster`, `roastLevel`, `process`), the `archetype`, the effective age of the lot about to be ground (or
null) and `slowFed`. Each brew comes with the same four fields of its coffee and its effective age, both as its bag is now.

**Samples** are brews that are not deleted and not `groundFrozen`, have a `grindSetting`, and share the target's grinder,
archetype and current burr baseline. Their value is the adjusted reading, and their age can be null.

**Tiers.** The first with at least one sample is used, alone:

| Tier | Samples |
| --- | --- |
| 1 | The same `coffeeId`, any bag. |
| 2 | The same roaster and roast level. If the target has a process and some of these share it, only those. |
| 3 | The same roast level and process, any roaster. |

A tier whose roaster, roast level or process the target lacks is skipped (for tier 2, the process may be missing). The
process `other` counts as missing, since two of them need have nothing in common.
Roasters are compared trimmed, in lower case, with runs of spaces as one and accents removed: `"  Café  Río"` equals
`"cafe rio"`.

**Feeding.** Only samples with the target's `slowFed` are looked at, through all three tiers. If none has any, the three
tiers are tried again with the others, and the result says `feedingMatched: false`. The two are never mixed.

**Weights.** Each sample weighs `taste × nearness`:

- `taste` is 1 for `balanced`, 0.5 for a brew with no taste and 0.2 for any other **(default)**;
- `nearness` is `max(0.01, exp(−(age − target age)² / 50))`, a bell curve with σ = 5 days. When either age is null it is
  `exp(−0.5)`, as if they were 5 days apart.

**The value** is one of two:

- **Fit**, in tier 1 when the target has an age, and at least 3 `balanced` samples have one, with 5 days or more, after `fix6`,
  between the youngest and oldest. A least-squares line of value against age, weighted by `nearness`, over those samples alone. It is read
  at the target age, kept within 5 days of the youngest and oldest sample.
- **Mean** otherwise: the weighted mean of all the tier's samples.

The result is `{ recommendedGrind, tier, sampleCount, feedingMatched, method, basisLabel }`, with `method` `fit` or `mean`, or null when no tier has a
sample. `recommendedGrind` is snapped. `sampleCount` counts the samples used: for a fit, the balanced ones.

**`basisLabel`** joins with " · ":

- the tier: `Same coffee`; `Same roaster, light roast`, with `, washed` added when only the same process was used; or
  `Light roast, washed coffees`. Underscores become hyphens: `Medium-light roast, wet-hulled coffees`;
- `1 brew` or `5 brews`, from `sampleCount`;
- on a fallback, `normal-fed brews` or `slow-fed brews`, whichever the samples are.

**Examples**, on a scale of 0 to 10 by 0.1, tier 1:

| Target age | Samples: value at age | Method | Working | Result |
| --- | --- | --- | --- | --- |
| 12 | 4.0 at 10 balanced; 4.4 at 12 sour; 3.8 at 20, no taste | Mean of 3 | Weights 0.9231, 0.2, 0.1390 → 4.0414 | **4.0** |
| 15 | 4.6 at 8, 4.4 at 12 and 4.1 at 18, all balanced; 5.5 at 9 sour | Fit of 3 | Slope −0.05 a day → 4.25 | **4.3** |
| 40 | The same three balanced ones | Fit of 3 | Read at 23, not 40 → 3.85 | **3.9** |
| None | 4.0 undated, balanced; 4.4 at 12, bitter | Mean of 2 | Weights 0.6065, 0.1213 → 4.0667 | **4.1** |

### Trend line

The line on the drift chart is the same least-squares fit with every weight 1, over the `balanced` brews on show that have an
age and are not `groundFrozen`. It needs 3 of them across 5 days, is drawn from the youngest to the oldest and no further, and
there is one per baseline and feeding style.

### Drift in words

`driftOf(line, grinder)` says what a trend line shows, as in "About 0.1 finer every 4 days", or null when that is too little to say.
With `s` the line's slope a day, `span` the days it covers and `e` the standard error of `s`
(`√(Σ residual² / (n − 2) / Σ (age − mean age)²)`):

1. Fewer than 5 brews **(default)**: null.
2. `(|s| + 2e) × span` is less than one step of the grinder **(default: 2 errors)**: it stays the same, `{ way: null }`.
3. `|s| ≤ 2e`, or `|s| × span` is less than a step: null.
4. Otherwise `{ way, amount, days }`. `amount` is the fewest whole steps for which `days = amount / |s|` is within 15% of a whole number
   of days, from 1 up, counting from `max(1, roundTo(|s| / step, 0))` steps. `way` is finer or coarser with age, by the grinder's scale.

**Examples**, balanced brews at 8, 12, 16, 20 and 24 days, with a step of 0.1 where lower is finer:

| Grinds | Slope a day | Result |
| --- | --- | --- |
| 4.6, 4.5, 4.4, 4.3, 4.2 | −0.025 | 0.1 finer every 4 days |
| The same, where higher is finer | −0.025 | 0.1 coarser every 4 days |
| 5, 4.72, 4.44, 4.16, 3.88 | −0.07 | 0.2 finer every 3 days |
| 8, 6.8, 5.6, 4.4, 3.2 | −0.3 | 0.3 finer every day |
| 4.4 five times | 0 | Stays the same |
| 4.6, 4.2, 4.7, 4.3, 4.5 | −0.0025 | Null: the scatter hides it |
| 4.6, 4.5, 4.4, 4.3 | −0.025 | Null: 4 brews |

## Guided espresso

`diagnose(input)` turns one shot and its taste into one next action. It is for `espresso` brews only.

| Input | |
| --- | --- |
| `doseGrams` | The shot's. |
| `yieldGrams`, `brewTimeSeconds` | The shot's, or null. |
| `tasteBucket` | What the user tapped. |
| `step` | 1 to 4: the brew's `guidedStep`. |
| `grindSetting`, `grinder` | The setting and the four `scale…` fields, or null. |
| `basketGrams` | The brewer's `defaultBasketGrams`, else the dose of the first brew of the [session](#sessions). |
| `previous` | The **previous shot**: the brew that `previousBrewId` leads to, passing over deleted ones and those that say nothing about the recipe: without a recommendation, or with `puck_prep` or `measure`. Of several in a row with the same `between` or limit it is the first. Null when there is none, or when it was ground on another grinder or before a burr swap. |

`last` is the recommendation of the previous shot if it was accepted, else null. A `manual` one counts as null, and so does one whose
`value` the user put back to `from`. Its step is its `nextStep`.

Two numbers come from the shot. **Ratio** is `fix6(yield / dose)`. **Flow** is `fix6(time × 2 × dose / yield)`: how long the shot would
have taken to reach 1:2, so a shot stopped early or late is still judged fairly. Each is null when a part it needs is missing or 0, so a
shot with a yield and no time has a ratio.

### The rules

Take the first that applies. "Go on" means carry on with the next step's rules for the same shot.

1. **`both_sour_bitter`**, at any step: `puck_prep`. Uneven water flow, not grind. Stay at this step.
2. **`balanced`**, at any step: `keep`, with `dialedIn: true`. Next step 4.
3. **Step 1, dose.** If `fix6(|dose − basketGrams|)` is above 0.5: `dose`, with `basketGrams`. Stay at step 1. Otherwise go
   on to step 2.
4. **Steps 3 and 4, drifted.** If flow is below 20 or above 40 s, and `last` is null or did not ask for a change: go back to step 2.
   This is a bag that has aged since it was dialed in. When `last` was `between` or a limit, the flow must also have moved further
   out by more than 15 % of the previous shot's **(default)**, if that has one. That is as close as the grinder gets, and going back
   for a flow that was out already, or varies a little, would start the same round again, for good.
5. **Step 2, coarse grind.**
   - No flow: `measure`. Stay at step 2.
   - Flow below 25 s: `grind_finer`. Above 35 s: `grind_coarser`. Stay at step 2. The number of grinder steps is
     `max(1, min(3, floor(fix6(0.05 × (scaleMax − scaleMin) / scaleStep))))`, but 1 if `last` was a step 2 grind move of 1, or in
     the other direction. If `last` was both, the window falls between two settings: go on to step 3 without looking at the ratio.
     Without a grinder the number is null, except where it is 1.
   - Ratio, rounded to 2 decimals, below 1.8 or above 2.2: `yield_up` or `yield_down`, to 2 × dose. Stay at step 2, or
     go on to step 3 when the new yield in whole grams does not move that way.
   - Otherwise go on to step 3.
6. **Step 3, yield.** No ratio: `measure`. `sour` and `syrupy` want `yield_up`, to yield + 0.3 × dose; `bitter` and `watery` want
   `yield_down`, to yield − 0.3 × dose. Either is kept between 1.3 × dose and 3 × dose. Stay at step 3. Go on to step 4 when the ratio is
   already at or past 3 (up) or 1.3 (down), when the new yield in whole grams does not move that way, or when `last` was a step 3 yield
   move the other way.
7. **Step 4, fine grind.** `sour` and `watery` want `grind_finer`, `bitter` and `syrupy` `grind_coarser`, by 1 step. If `last` was a
   step 4 grind move the other way, or was `between` and the previous shot's taste wanted the same as this one: `between`. Stay at step 4.

Yields are rounded to whole grams. New grind settings are snapped. If snapping leaves the setting where it was, or moves it the wrong
way, the grinder is at its end: `limit_finer` or `limit_coarser`. Without a grinder or a setting, a grind action only says which way to
turn. `steps` is the number the rule asked for, also when the end of the scale cut it short. Whenever there is no value for the next shot,
`field`, `from` and `value` are all null, and so is `steps`, except for a grind action, where the next shot's rules need it. All windows
include their ends.

### The recommendation

What `diagnose` returns and `guidedRecommendation` stores, validated by the shared schema:

```ts
{
  version: 1,
  action: 'dose' | 'grind_finer' | 'grind_coarser' | 'yield_up' | 'yield_down' | 'puck_prep' | 'keep'
    | 'measure' | 'between' | 'limit_finer' | 'limit_coarser' | 'manual',
  field: 'doseGrams' | 'grindSetting' | 'yieldGrams' | null,
  from: number | null,      // the shot's value
  value: number | null,     // for the next shot
  steps: number | null,     // grinder steps, for a grind action: 1 to 3, or what the user chose
  nextStep: 1 | 2 | 3 | 4 | null,
  dialedIn: boolean,
}
```

No text is stored. `guidedText(recommendation, format)` makes it, so wording can improve later, with `format` writing the numbers in the
user's locale. `manual` is never returned by `diagnose`: it
is the next grind a user sets by hand. It takes the `nextStep` of the recommendation it replaces, or the brew's own `guidedStep` when there is
none.

| Action | Headline | Why |
| --- | --- | --- |
| `dose` | Use {value} g of coffee | Keeping the dose the same means only one thing changes at a time. |
| `grind_finer`, next step 2 | Grind finer: {value} | The water ran through too fast to take enough flavor from the coffee. |
| `grind_coarser`, next step 2 | Grind coarser: {value} | The water ran through too slowly, which pulls out bitterness. |
| `yield_up`, next step 2 | Let it run to {value} g in the cup | Twice the weight of the dose is the starting point to compare from. |
| `yield_down`, next step 2 | Stop at {value} g in the cup | Twice the weight of the dose is the starting point to compare from. |
| `yield_up`, next step 3 | Let it run to {value} g in the cup | More water through the coffee softens sharp or heavy flavors. |
| `yield_down`, next step 3 | Stop at {value} g in the cup | Stopping sooner leaves bitterness behind and keeps the cup stronger. |
| `grind_finer`, next step 4 | Grind a touch finer: {value} | A small step brings out a little more sweetness and body. |
| `grind_coarser`, next step 4 | Grind a touch coarser: {value} | A small step takes the harsh or heavy edge off. |
| `puck_prep` | Keep the recipe, redo the puck | Sour and bitter together usually means water found a crack in the puck, the pressed coffee, so spread and tamp it evenly. |
| `keep` | That's it. Keep this recipe | You found the balance, so repeat it. |
| `measure` | Time and weigh the next shot | Without the time and the weight in the cup, the next change would be a guess. |
| `between` | Stay with this grind | You are between two settings, which is as close as this grinder gets. |
| `limit_finer` | Your grinder is at its finest | It can't go finer, so try a slightly larger dose. |
| `limit_coarser` | Your grinder is at its coarsest | It can't go coarser, so try a slightly smaller dose. |
| `manual` | Next grind: {value} | You set this one yourself. |

Without a value the headline drops the colon and what follows.

### Examples

18 g dose, 36 g yield, 28 s, sour, grind 4.0 on 0 to 10 by 0.1 (`lower_is_finer`), 18 g basket and no previous shot, except as given. With a
`last`, the previous shot was the same but for what is given of it.

| Step | Shot | Flow | Result | Next step |
| --- | --- | --- | --- | --- |
| 1 | 16 g dose | | `dose` 18 | 1 |
| 1 | 18 s | 18 | `grind_finer` 3.7, 3 steps | 2 |
| 2 | 44 s, bitter | 44 | `grind_coarser` 4.3, 3 steps | 2 |
| 2 | 40 s, bitter; `last` `grind_finer` by 3 at step 2 | 40 | `grind_coarser` 4.1, 1 step | 2 |
| 2 | 18 s; `last` `grind_finer` by 1 at step 2 | 18 | `grind_finer` 3.9, 1 step | 2 |
| 2 | 23 s; `last` `grind_coarser` by 1 at step 2 | 23 | `yield_up` 41 | 3 |
| 2 | 27 g in 21 s | 28 | `yield_up` 36 | 2 |
| 2 | As given | 28 | `yield_up` 41 | 3 |
| 2 | Bitter | 28 | `yield_down` 31 | 3 |
| 3 | 41 g in 31 s; `last` `yield_up` at step 3 | 27.22 | `yield_up` 46 | 3 |
| 3 | 41 g in 31 s, bitter; `last` `yield_up` at step 3 | 27.22 | `grind_coarser` 4.1, 1 step | 4 |
| 3 | 54 g in 42 s, the 1:3 limit | 28 | `grind_finer` 3.9, 1 step | 4 |
| 4 | Watery | 28 | `grind_finer` 3.9, 1 step | 4 |
| 4 | Bitter; `last` `grind_finer` by 1 at step 4 | 28 | `between` | 4 |
| 4 | Bitter; `last` `between`, also bitter | 28 | `between` | 4 |
| 4 | 44 s, bitter; `last` `between`, also bitter and 44 s | 44 | `between` | 4 |
| 4 | 44 s, bitter; `last` `between`, also bitter | 44 | `grind_coarser` 4.3, 3 steps | 2 |
| 4 | 40.3 s, bitter; `last` `between`, also bitter and 39.8 s | 40.3 | `between` | 4 |
| 4 | 15 s; `last` `keep` | 15 | `grind_finer` 3.7, 3 steps | 2 |
| 4 | Grind 0 | 28 | `limit_finer` | 4 |
| 3 | Both sour and bitter | 28 | `puck_prep` | 3 |
| 2 | Balanced, 22 s | 22 | `keep`, dialed in | 4 |
| 2 | No time | | `measure` | 2 |
| 2 | 18 s; grind 20 on 0 to 40 by 1, `higher_is_finer` | 18 | `grind_finer` 22, 2 steps | 2 |

A test also pulls simulated shots until the engine stops suggesting changes, on several scales, and then some more, to prove that it never
swings between two settings for good.

### The next shot

- `guidedStep` of the next brew is `nextStep`, or the last brew's own `guidedStep` if the recommendation was declined or there is none. One that
  was not answered moves the step on, but does not count as `last`. The first brew of a session starts at 1.
- `keep`, `puck_prep`, `measure`, `between` and the two limits are stored with `guidedAccepted: true` at once, since there is nothing to accept.
- Accepting sets `guidedAccepted` to true. The next brew cloned from this one gets `value` in `field`. The user can change `value`
  before accepting. `withValue` makes what is stored then: `steps` is the number they chose, so the next shot is judged by the change that
  was made. A grind turned the other way from the advice, or not at all, becomes a `manual` one, and a yield takes the action of its direction.

### Sessions

A session is every brew that leads back to the same first brew through `previousBrewId`, in the order of `brewedAt`, then `id`. Deleted
brews are followed but not shown, and "the first brew of the session" is the first one shown.

### From one shot to the next

Each shot of a session is compared with the one shown before it, also when it was cloned from an earlier one. `grindChange` takes the
two readings from [`stitch`](#burr-baselines-and-zero-offsets):

- `other_grinder` when they were ground on two grinders, and `burrs_swapped` when the burrs were swapped in between: such settings say
  nothing about each other;
- otherwise `by`, the difference of the adjusted readings to 2 decimals, and whether that is `finer` or `coarser` on this grinder. `zeroMoved`
  says that the difference of the raw readings is another one, because the zero was adjusted in between;
- nothing when either has no grind, or the grinder is gone.

On a scale where lower is finer, with the zero moved by +0.5 between the shots where it says so:

| From | To | Zero moved | Change |
| --- | --- | --- | --- |
| 4.3 | 4.1 | | 0.2 finer |
| 4.3 | 4.8 | +0.5 | The same grind |
| 4.3 | 4.6 | +0.5 | 0.2 finer |

The other differences are of the values as they are shown: 28.4 s and 31.6 s read 28 s and 32 s, and are 4 s apart.

## Cloning a brew

`nextBrew({ bag, brewer, history, at, from })` fills the logger when Brew is tapped, and tells the Bar what to say before that.
`history` is `brewHistory(rows)`, every brew made ready for many such questions. The **source** is the first of:

1. the latest brew, by `brewedAt` then `id`, of this bag and brewer. The new brew's `previousBrewId` is its id;
2. the latest of the same coffee and brewer, from another bag;
3. the latest of the same brewer;
4. none, which leaves the [brewer's defaults](spec.md#starting-recipes).

For 2 to 4, `previousBrewId` is null, and the grind is the predictor's, or empty when it has none. Deleted brews are never a source.

| Fields | From the source |
| --- | --- |
| `temperatureMode`, `drinkStyle`, `drinkStyleCustom`, `doseGrams`, `waterTempC`, `yieldGrams`, `waterWeightGrams`, `iceWeightGrams`, `dilutionWaterGrams`, `steepTimeSeconds`, `pressureNote`, `extractionParams`, `slowFed`, `grinderId` | Copied. An archived grinder is replaced by the default one, and the grind by the predictor's. Without a source, `slowFed` is the grinder's `defaultSlowFed`. |
| `grindSetting` | Source 1 only: its adjusted reading, so a zero adjustment since then is included. If the burrs have been swapped since, the raw reading, and the logger says "Burrs swapped since this brew". |
| `groundFrozen`, `freezeIntervalId` | Frozen when the bag's `status` is `frozen`, or when source 1 was and the bag still has an open portion with beans. The portion is the one with the earliest `frozenAt`, then `id`. |
| `brewTimeSeconds`, `preInfusionSeconds` | Empty: they are measured. The source's are shown beside the field ("Last 29 s"). |
| `tasteBucket`, `rating`, `notes`, the three guided fields | Empty, except `guidedStep` as above. |

Last, an accepted recommendation of source 1 is applied over these. A `grindSetting` value is translated as the source's own reading is. It is not
applied when the burrs were swapped since or the grinder was replaced.

Tapping Brew again on a brew names it with `from`, and it goes before the latest one of its brewer: as source 1 for its own bag. If that bag is
finished the user picks another, and it counts as source 2 or 3 for that bag. With another brewer picked, or when it was deleted, it is ignored.

**Examples.** The source is an espresso of 18 g → 36 g, ground at 4.3 and balanced, on a scale of 0 to 10 by 0.1:

| Since, or in place of that | Source | Grind | Also |
| --- | --- | --- | --- |
| Nothing | 1 | **4.3** | |
| The zero moved by +0.5 | 1 | **4.8** | |
| The burrs were swapped | 1 | **4.3** | "Burrs swapped since this brew" |
| A grind of 4.1 was accepted, then the zero moved by +0.5 | 1 | **4.6** | |
| A yield of 40 g was accepted, then the burrs were swapped | 1 | **4.3** | 18 g → 40 g |
| It was another bag of the coffee | 2 | **4.3**, predicted | No `previousBrewId` |
| It was a coffee with nothing in common | 3 | Empty | |
| No brews, and a pour-over brewer without defaults | 4 | Empty | 15 g → 240 g at 94 °C |

## Cost

- Of a dose: `roundTo(priceCents × doseGrams / initialWeightGrams, 0)`, or null without a price. 18 g from a 250 g bag for $22.00 is 158:
  $1.58.
- **Cost per cup** of a bag: the same with the mean dose of its brews that are not deleted. Null without a price or brews. A cup is one brew,
  however many people shared it.

## Caffeine

```
mg = roundTo(1000 × doseGrams × G × 1.15 × B, 0)
```

for a whole brew. Servings are applied when it is counted, never here.

| `caffeineClass` | G | | Archetype | B |
| --- | --- | --- | --- | --- |
| `arabica` | 0.013 | | `espresso` | 0.70 |
| `robusta` | 0.024 | | `stovetop` | 0.80 |
| `half_caf` | 0.007 | | `pour_over` | 0.90 |
| `decaf` | 0.001 | | `immersion` | 0.90 |
| `custom` | `customCaffeineFraction` | | `custom` | 0.80 **(default)** |

A brewer's `extractionFactorOverride` replaces B. A `custom` coffee without its fraction, which the data model does not allow, counts as arabica. An AeroPress is an `immersion` brewer made with 0.80.

| Brew | mg |
| --- | --- |
| 18 g arabica, espresso | 188 |
| 18 g robusta, espresso | 348 |
| 18 g half-caf, espresso | 101 |
| 18 g decaf, espresso | 14 |
| 15 g arabica, pour-over | 202 |
| 15 g arabica, AeroPress | 179 |

### Active caffeine

`activeMg(entries, t)` adds `caffeineMg × servings × 0.5^(h / halfLife)` over the entries that are not deleted, where `h` is the hours from
`consumedAt` to `t` and `0 ≤ h < 48`. A drink counts in full from the moment it is logged; there is no rise.

**Bedtime** is the first instant at or after now that is `bedtime` in the bar's zone. Each date has one, given by [`instantAt`](#days): in an hour
that the clocks repeat it is the first of the two, and in one that they skip it is the moment they jump. The projection is `activeMg` at that
instant of what has been drunk so far, and it is over when it is above `bedtimeCutoffMg`.

**Example**, with a half-life of 5 h: 188 mg at 08:00, and half of a 202 mg brew at 13:00.

| At | Active mg |
| --- | --- |
| 08:00 | 188 |
| 13:00 | 94 + 101 = 195 |
| 15:00 | 147.78 |
| 22:30 | 25.19 + 27.06 = **52.25**, over a cutoff of 50 |

### The day

A day is a calendar date in the bar's zone. Its total is the sum of `caffeineMg × servings` of its entries, and what remains is the limit minus
that, at least 0. What it is over by is the other way round, also at least 0. The state is `over` above the limit, `near` from 80 % of it **(default)** and `under` below that, or with nothing drunk. Amounts are shown rounded to
whole mg, and judged unrounded. With a limit of 400: 319 is under, 320 and 400 are near, and 400.5 is over.

### The curve

Points from midnight at the start of today to 2 hours after bedtime **(default)**, every 15 minutes, with two more at each `consumedAt` in that
range, just before and just after the drink, so its rise is upright. Both have the instant of the drink. Like the projection, it has only
what has been drunk so far. It also gives the points for now and bedtime, which are on the line too.
