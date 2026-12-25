# 0004: The brew engine, bean age and frozen portions

Status: accepted (2026-12-25)

## Context

Dial's value is in a few calculations: how old beans are when part of them was frozen, how old readings compare after a grinder was
adjusted, where to start a new bag, what to change after a bad shot, and how much caffeine is still active. They must work offline, give the same
answer everywhere, and be explainable to the person at the bar. The owner fixed the main rules: the 0.08 rate, the three tiers, the four steps and
the caffeine formula. This records what was decided to make them exact. The definitions are in [algorithms.md](../algorithms.md).

## Decisions

**Pure functions in `packages/shared/src/engine/`.** They take the time, zone and rows as arguments. No model, no network, no randomness. Raw readings are never
rewritten: age, translated grind and predictions are computed when read.

**`remainingWeightGrams` is only what is on the counter** (owner, 2026-12-24). Frozen beans are on `freeze_intervals`, and thawing adds them back. Freezing a
whole bag is the same act with everything in it, so a portion always has a weight and there is no special case.

**A brew ground from frozen takes its dose from its portion**, and from the counter when no portion is named or it has been thawed since.

**Each portion ages by itself, and mixing goes by weight.** Freezing half a bag does not make the other half younger. When a portion is thawed into beans that
stayed out, the bag's age becomes the average by weight, which needs one stored number, `thawShare`. Taking the union of all freeze intervals instead would
credit the counter with days it was not frozen, and showing two ages for beans in one jar would help nobody.

**A bag's status is derived** from whether it is finished, opened, and where its beans are. The status the owner listed stays as a stored column, but no two devices can
disagree about it.

**Ages are measured in local calendar time**, so daylight saving never moves them and "12 days" always matches the calendar.

**Charts and predictions use the bag as it is now; history uses snapshots.** Correcting a roast date repairs the drift chart, and a brew still says what was believed on
the day.

**The predictor never mixes tiers or feeding styles.** Slow-fed and normal-fed brews are separate, and using the other kind is said out loud. Samples weigh by taste and
nearness in age, and only a balanced history of the same coffee is extended along a line. It reads at most 5 days beyond its data.

**The guided engine judges flow, not raw time.** A shot stopped at 1:1.5 is quicker without the grind being wrong, so its time is scaled to 1:2 first. It remembers the
last change it suggested. Without that it can swing between two settings for good on a grinder with coarse steps, which a simulation showed. A second turn
ends the step. For the same reason a grinder that is between two settings, or at the end of its scale, stays there until the flow changes.

**Balanced ends the session at any step.** A shot that tastes right is the goal, whatever its time.

**Recommendations are stored as data, not text**, so the wording can change and be tested apart.

**`servings` multiplies one whole brew.** 0.5 is half of a shared carafe. `caffeineMg` is for one serving, so changing the servings touches one field.

## Consequences

- The constants marked (default) in algorithms.md are starting points. They are in one file, and changing one needs no migration.
- A backdated freeze or thaw changes the ages of past brews on the chart, but not their snapshots.
- `thawShare` depends on the counter's weight at the time. If that was off, so is the age, a little.
- Shots without a time or weight get no advice but to measure.
