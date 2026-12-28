# Dial: product spec

Status: accepted (2026-12-25). This describes the first version, v1.0.

The product decisions here are locked. Items marked **(default)** were not decided by the owner. They are
starting points that fit the rest and can change without a new decision. The tables and write rules are in
[data-model.md](data-model.md), the calculations in [algorithms.md](algorithms.md), the look in
[branding.md](branding.md) and the reasons in [decisions](decisions/). The task cards for v1.0 were written earlier:
where one differs from these documents, the documents win.

## Purpose

Dial is a self-hosted, offline-first app for running a home coffee bar. It dials in recipes, shows how the
grind has to drift as beans age, keeps track of the bags in the cupboard and the freezer, and adds up the
day's caffeine. It is a **10-second companion at the bar** on a phone and an **analytics workbench** on a
desktop.

Two people use it, each with an account of their own:

- **An experienced brewer** dials in espresso, pour-over and more. They want grind-drift charts across bags of
  the same coffee, ages that allow for the freezer, and logging that takes no thought in the morning.
- **An espresso beginner**, on an iPhone, wants a calm screen that changes one thing at a time and says in plain
  words what to do next.

Dial is the fourth app beside Catch, Throw and Bounce. It has its own repository, server, accounts, database
and releases, and no links to the others ([ADR 0001](decisions/0001-stack.md)).

## Principles

1. **Ten seconds at the bar.** From opening the app to a running timer is two taps: Brew, Start. Nothing that can be
   filled in is asked.
2. **Damp hands, no keyboard.** Bar controls are large steppers, at least 44 px, bound to the grinder's step.
3. **Instrument, not decoration.** Neutral cards, tabular numerals, and color only for the brand, a status or data.
   Never by color alone.
4. **One concrete next step.** Guidance is one action and one sentence, worked out on the device by fixed rules.
5. **History never changes by itself.** Raw readings and what a brew was made with stay as they were logged.
6. **Forgiving.** Everything done at the bar can be undone, and a deleted brew or drink waits in the [Trash](#trash). Weights
   are corrected in one tap, and nobody has to account for waste. Only deleting a bag, coffee, grinder or brewer has no Undo, so it asks first.

The tone is matter-of-fact and calm. A bad shot is information, not a failure.

## Two modes

Each user picks **Guided** or **Streamlined** on first run and can switch at any time in Settings. The switch takes effect
at once and changes only what is shown. No data is lost, and a value hidden in Guided is kept and still cloned.

| | Guided | Streamlined |
| --- | --- | --- |
| Bar | One bag at a time leads; the rest are below | All open bags, equal |
| Brew logger | [Essential fields](#fields-by-archetype); the rest behind More | All of the archetype's fields |
| Espresso | [The 4 steps](#guided-espresso), with one recommendation after each shot | No steps. "Next shot" sets the next grind by hand |
| Custom archetype | Hidden | Offered last |
| Slow-fed toggle and default | Hidden | Shown |
| Burr & Zero Log | Hidden | In a grinder's view |
| Drift explorer | Hidden | In Insights, on phones too |
| Grind prediction | Shown, with where it comes from | The same |
| Cellar, history, caffeine, timer, Trash | The same | The same |

A brewer of the Custom archetype that exists already is still shown in Guided. Only making a new one is hidden.

## Navigation

Three main pages, **Bar**, **Cellar** and **Insights**, and one action, **Brew**
([ADR 0005](decisions/0005-app-shell.md)). Phones have a floating dock at the bottom and swipe between the pages;
desktops, and phones held sideways, have the same dock on its side at the left. The header has the title, the sync indicator, Settings and
the account.

| Address | Shows |
| --- | --- |
| `/` | Bar |
| `/cellar`, `/cellar?view=gear` | Beans, Gear |
| `/insights`, `/insights?view=history`, `/insights?view=drift` | Caffeine, History, Drift |
| `/brew?bag=…&brewer=…` | The brew logger, for a new brew |
| `/brew?from=…`, `/brew?edit=…` | The same, to brew one again or to edit it |
| `/settings/…` | Settings |

`bag`, `coffee`, `grinder`, `brewer` and `brew` as search parameters on a main page open that thing's view: in a pane beside the page where
that has room (at least 644 × 480 px, so on an unfolded phone too), and in a bottom sheet otherwise. Back and Escape close it. At most one is
open.

Folding, unfolding or turning a device keeps everything: the page, its tab, the open view, the scroll position, what is typed, a running timer
and the focus. An open sheet becomes the pane, and the pane the sheet.

## Bar

The home page answers "what am I brewing?".

- **A card for each `active` bag**, the one brewed most recently first, then by when it was opened. It shows:
  - the coffee's name and roaster;
  - **remaining grams**, large. Frozen beans stand beside it: "150 g + 100 g frozen";
  - the freshness badge with the age: "Peak · 12d", "Opened 5d" for an undated bag;
  - cost per cup, when the bag has a price;
  - a row for each brewer it has been used with, the last used first, at most 3: the brewer's name, the last recipe
    ("18 g → 36 g · 4.3 · 29 s") and its taste mark, with a **Brew** button (**Pull** for espresso). An accepted change for the next
    shot shows on the row: "Next: 4.1". So does a grind that reads differently since the zero was adjusted, and "Burrs swapped since".
    A bag that has not been brewed yet has a row for the brewer that the dock's Brew would pick;
  - **Another brewer**, which picks one that has no row, and starts the brew. For a new pair the row shows the predicted
    grind and its basis: "Start at 4.3 · Same coffee · 5 brews". With no prediction it says "No history yet".
- **In the freezer**: a collapsed row for `frozen` bags, with the count, open from the start when there is nothing else to brew. Each offers Thaw, and Brew from frozen.
- **A caffeine chip** at the top: "188 mg today", in the over-budget color with "over" when it is. It opens Insights. Its **+** opens
  the quick-add sheet.
- A bag with an empty counter says "Empty" and offers **Thaw** if some is frozen, and **Finish bag** otherwise.
- `resting` bags are not here. With no active bag but some resting ones, the page offers to open one of them.

In Guided the first bag's card is full size, and the others are one line each that expands.

The dock's **Brew** goes back to a brew whose timer runs or is paused. Without one it starts with the bag and brewer of the latest brew whose bag is not finished and whose brewer is not archived. Otherwise it
takes the first bag on the page and the brewer last used with it, else a default brewer (the first of espresso, pour-over, immersion,
stovetop and custom that has one), else the oldest. **Brew from frozen** picks the brewer the same way. Pickers leave out finished bags and
archived gear.

**Empty.** With no bags: "Your bar is empty", and the [setup steps](#first-run) still to do. With only finished bags: "Open a new bag", which
goes to the new bag form.

## Brew logger

A full-screen page on a phone and a page with the timer beside the fields on a desktop. It opens filled in by [cloning](algorithms.md#cloning-a-brew), so
an unchanged recipe needs only the timer and Save.

- **Header:** the bag with its remaining grams and age, the brewer and the grinder. A tap on any changes it. Changing the bag or brewer fills the
  form again, and keeps what the user has typed. Changing the grinder sets the grind to its prediction, or empty, and Slow-fed to its default.
- **Fields** by archetype, below. Numbers are steppers: a tap moves one step, holding repeats, and a tap on the number itself types it.
- **Timer**, below.
- **Hot or Iced**, and **Drink style**.
- **Ground from frozen**, when the bag has frozen beans or in Streamlined. With several portions, which one.
- **Slow-fed**, in Streamlined.
- **Servings**: how much of it you drank, 1 at first, in steps of 0.25 from 0 to 1 and then of 1. "Half" for a carafe shared by two. 0 reads "Not for
  me". It changes only the caffeine.
- **Save** pauses a running timer first, and resets it after. The time of the brew is when the timer was last paused, or the moment of Save without
  one, and can be changed in Edit. The logger closes to the page it was opened from, which asks **How did it taste?** and shows a toast with Undo.
  Undo deletes the brew, closes the question and brings the draft back. Taste can be skipped, and set later in the brew's view.

A value filled in by a prediction or an accepted recommendation says so under its field. Dose is the only field that must have a value. A dose above what the
counter has is allowed, with "Only 10 g left".

On a phone held upright the timer stays in view while the fields scroll under it, unless a keyboard or a very large font leaves too little room for both.

Leaving without saving keeps the draft on the device. There is one for each account. The dock's Brew then reads **Resume**, and the logger offers Discard,
with Undo. Brew on another bag or brewer replaces the draft, with Undo; while its timer runs, it opens the draft instead.

### Fields by archetype

**Bold** fields are the essential ones that Guided shows. The steps are **(default)**.

| Archetype | Brewers | Fields |
| --- | --- | --- |
| Espresso | Machines | **Dose**, **Grind**, **Yield**, **Shot time**, ratio (computed), Pre-infusion, Water temperature, Pressure or profile note |
| Pour-over | V60, Kalita, Chemex, Origami | **Dose**, **Grind**, **Water**, **Water temperature**, **Brew time**, **Ice** (Iced only), ratio (computed) |
| Immersion / Hybrid | AeroPress, French Press, Hario Switch, Clever, cold brew | **Dose**, **Grind**, **Water**, **Water temperature**, **Steep time** (seconds, or hours for cold brew), Total time, Dilution water, ratio (computed) |
| Stovetop / Moka | Moka pot, phin | **Dose**, **Grind**, **Water**, **Brew time**, Water temperature |
| Custom | Anything else | Every field above, and named values of the user's own |

- **Ratio** is yield / dose for espresso, and (water + ice) / dose for the rest, shown as "1:2.0". When both water and dilution are set, immersion also shows
  the final strength: (water + dilution) / dose.
- Stepper sizes: dose 0.1 g, yield and water 1 g, ice 5 g, temperature 1 degree in the user's unit, times 1 s (cold brew 1 h), grind the grinder's
  `scaleStep`.
- Steep time is entered in hours when it is 2 h or more, or when the drink style is Cold Brew.
- For an iced pour-over, the first time Iced is turned on, a third of the water moves to ice **(default)**: 240 g becomes 160 g and 80 g of ice.
  Turning Iced off adds the ice back to the water and empties it.

### Drink style

| Archetype | Hot | Iced | First choice |
| --- | --- | --- | --- |
| Espresso | Straight Espresso, Americano, Cortado, Flat White, Cappuccino, Latte, Custom | Straight Espresso, Americano, Latte, Custom | Straight Espresso |
| Pour-over | Filter/Black, Latte, Custom | Filter/Black, Latte, Custom | Filter/Black |
| Immersion | Filter/Black, Latte, Custom | Filter/Black, Cold Brew, Latte, Custom | Filter/Black |
| Stovetop | Filter/Black, Americano, Cappuccino, Latte, Custom | Filter/Black, Latte, Custom | Filter/Black |
| Custom | All | All | Filter/Black |

Switching between Hot and Iced keeps the style if it is offered. Otherwise a milk drink becomes Latte, and anything else the first choice. Custom has a name of
its own.

### Starting recipes

What a brewer starts with when there is nothing to clone. The brewer's own defaults come first, then its archetype's **(default)**.

| Archetype | Dose | Ratio | Water |
| --- | --- | --- | --- |
| Espresso | `defaultBasketGrams`, or 18 g | 2 | 93 °C |
| Pour-over | 15 g | 16 | 94 °C |
| Immersion | 15 g | 15 | 94 °C |
| Stovetop | 15 g | 10 | Empty |
| Custom | 15 g | 16 | 94 °C |

Dose × ratio is the yield for espresso and the water for the others, rounded to whole grams.

## Brew timer

- **Wall clock.** Elapsed time is always `accumulatedMs + (Date.now() − startedAt)`, so a locked screen, a sleeping tab or a reload never makes it drift.
  A device clock that is set back takes no time away. One set forward counts as time gone by, since it looks the same as sleep.
  Its state is stored on the device for each account at every change.
- **Start, Pause, Resume and Reset**, and one **Split**: "First drip" for espresso, which fills in pre-infusion, and "Release" for immersion, which fills in steep
  time. Other archetypes have none. A second tap moves it to now, with Undo. Pausing fills in the shot, brew or total time, to 0.1 s as the timer shows
  it, and resuming goes on from there.
- Start, Pause and the split act as the finger lands. A second touch within 0.3 s is a wet finger's and does nothing.
- Pausing does not save the brew. Reset asks nothing and can be undone.
- One timer runs at a time. While it runs and the logger is closed, the dock shows it, and a tap goes back to the logger.
- The screen stays on through the Wake Lock API, asked for again when the page comes back, for the first hour of a timer **(default)**: nobody watches a
  cold brew. Without it the timer works the same.
- **Cues:** a soft sound and haptic on start, split and pause, and when espresso reaches 25 s **(default)**. Sound follows the setting, Android's ringer mode and
  iOS's silent switch. Nothing depends on them.
- A timer left running for over 24 h, or 72 h for immersion, is offered for discarding.

## Guided espresso

A strip shows the four steps: **1 Dose → 2 Coarse grind → 3 Yield → 4 Fine grind**. Only the current step's field stands out. The others are
locked, quietly: a tap on one says why and offers **Change anyway**, for this shot. One sentence says what to do in the step. The ratio is behind More. When the advice was for another field than the
step's, that field stands out. An empty field is never locked, and after a burr swap or with another grinder it is the grind that stands out.

After Save, **How did it taste?** offers six buttons: Sour / Sharp, Balanced, Bitter / Harsh, Both Sour & Bitter, Watery, Syrupy. One tap shows **one next
action and one sentence**, from the [engine](algorithms.md#guided-espresso), with:

- **Apply to next shot.** The value can be adjusted first. It is filled in on the next brew of this bag and brewer.
- **Not now**, which keeps the recipe and the step.

Advice that was not answered, because its sheet was closed or because it was given in Streamlined, is offered once more in the logger of the next shot.

A shot that is balanced ends with "That's it. Keep this recipe". The strip then reads "Dialed in", and the user goes on logging. If the beans age out of the window,
the engine goes back to step 2 by itself.

Changing the taste later works out a new recommendation, until a next shot exists. So does correcting the dose, yield, time, grind, grinder or brewer. The
new one is not accepted until the user accepts it. Other archetypes ask for the taste and give no recommendation.

**In Streamlined**, the taste stores the same recommendation without showing it, so the steps move on and switching modes keeps the place. After the taste, for every
archetype, **Next shot** (**Next brew**, for anything but espresso) offers a stepper for the grind. Setting it replaces the recommendation with a `manual` one, accepted.

## Cellar

Two tabs: **Beans** and **Gear**.

### Beans

Bags, grouped under their coffee, with each coffee's roaster, name, roast level and tasting notes. The coffees with an active bag come first, then resting, frozen and
finished, by name within each. Finished bags are folded: "3 finished". A coffee with no bags offers New bag.

- **A bag** shows its status, the freshness badge, a bar of the remaining weight (counter, then frozen in the frozen color, of the initial weight), and cost per cup.
- **Search** matches the coffee's name, roaster, origins and tasting notes. **Filters**: status, roaster and roast level. They are remembered on the device. Archived
  coffees show only with a filter of their own. Each filter that is on is a chip over the list, and its X takes off that one. **Clear** takes off all of them, and the search. The search is above the dock where that is at the bottom, and over the list elsewhere.
- **New bag** picks a coffee or makes one in the same form, then asks for the weight, roast date, price and **Start using it now**, which is on at first and sets
  `openedDate` to today.

**A bag's view** has its age with the working ("17.7 days: 15.3 on the counter, 30 frozen"), dates, weight, price, portions, notes and brews. Its actions take one tap and
all have Undo. Delete, a red bin at the top beside the pencil, is offered only for a bag without brews, and asks first:

| Action | What it does |
| --- | --- |
| **Open** | On a resting bag: sets the opened date to today. |
| **Adjust weight** | Sets the counter to what the scale says. |
| **Freeze** | All that is on the counter, or some of it. |
| **Thaw** | A portion, or some of it. |
| **Finish bag** | Takes it off the Bar. If beans are left in the freezer, it says so first. **Reopen** brings it back as it was. |

An undated bag shows days since it was opened, and says that it is left out of the drift chart until it has a roast date.

**A coffee's view** has its details, its bags and, in Streamlined, a link to its drift chart. Peak days can be set here.

**Empty.** "No coffee yet. Add the bag you're drinking now."

### Gear

**Grinders** and **Brewers**, the default ones first, then by name. Archived ones are folded at the end.

- **A grinder** has a name, scale (lowest, highest, step, and which way is finer), and optional brand, model and burrs. In Streamlined, also the default feeding.
- **Its Burr & Zero Log**, in Streamlined, is a timeline, newest first, with two actions:
  - **Swap burrs**: "Starts a fresh baseline. Earlier brews stay in the chart as their own line."
  - **Adjust zero point**: "The same grind now reads [+1.5] compared with before." The amount is optional. Its preview shows the last brew translated.
- **A brewer** has a name, an archetype that can't be changed later, and optional basket size, water temperature, ratio and caffeine extraction factor.
  New brewer offers common ones to start from **(default)**:

| Brewer | Archetype | Basket | Water | Ratio | Factor |
| --- | --- | --- | --- | --- | --- |
| Espresso machine | Espresso | 18 g | 93 °C | 2 | |
| V60 | Pour-over | | 94 °C | 16 | |
| Kalita Wave | Pour-over | | 94 °C | 16 | |
| Chemex | Pour-over | | 94 °C | 16 | |
| Origami | Pour-over | | 93 °C | 16 | |
| AeroPress | Immersion | | 88 °C | 14 | 0.80 |
| French Press | Immersion | | 94 °C | 15 | |
| Hario Switch | Immersion | | 93 °C | 15 | |
| Clever Dripper | Immersion | | 94 °C | 16 | |
| Cold brew | Immersion | | 20 °C | 8 | |
| Moka pot | Stovetop | | | 10 | |
| Phin | Stovetop | | 94 °C | 8 | |

**Empty.** "No grinders yet" and "No brewers yet", each with its New button.

## Insights

Three tabs: **Caffeine**, **History** and, in Streamlined, **Drift**.

### Caffeine

- **Today:** the total against the limit as a bar, with what remains or "40 mg over". The bar has a text label and never relies on its color.
- **The curve:** active caffeine from midnight until after bedtime, with now, bedtime and the cutoff marked. The part ahead is dashed. Beside it: "148 mg active now · 52 mg
  at 10:30 PM". A table for screen readers has the same values by the hour. Below it: "Estimates with a half-life of 5 h, not medical advice."
- **The timeline:** the day's brews and outside drinks together, newest first, with earlier days below. A brew's servings can be changed here, and an outside drink edited or
  deleted, with Undo.
- **Quick-add:** the presets, one tap each, logged now, with Undo. Holding one, or More, sets the time or servings. Custom takes a label and an amount.

**Empty.** "Nothing yet today", with the quick-add buttons, and a flat curve is left out.

### History

Every brew, newest first, by day, read from its snapshots: coffee and roaster, brewer, recipe, taste mark, rating, age, cost and caffeine. **Filters**: coffee, bag, brewer, grinder and
taste, each a chip that comes off by itself, as in [Beans](#beans). A bag's view shows the same list for that bag.

- **A brew's view** shows everything about it and its **session**: the chain of shots that led to it, with grind, yield, time and taste for each, and what changed from
  one to the next.
- **Edit**, the pencil at the top, opens the logger's fields, without the timer and with the brew's date and time, rating and notes. Nothing is filled in anew. Changes that are left
  unsaved are kept apart from the draft of a new brew. **Delete**, the red bin beside it, removes it at once, with Undo, which brings back the weight and the caffeine as well.
- **Brew again** [clones](algorithms.md#cloning-a-brew) it.

**Empty.** "No brews yet", with Brew if there is a bag. With a filter that matches nothing: "No brews match", with Clear filters.

### Drift

How the grind for a coffee moves as it ages. It opens on the coffee, grinder and archetype brewed most recently, among the brews it can show, or on the coffee whose view
it was opened from.

- **Y** is the grind, translated to the current zero, always with **finer at the top** and both ends labeled Finer and Coarser. **X** is effective days since roast.
- **A mark for each brew**, by taste, in both color and shape ([branding](branding.md#taste)). Its tooltip has the date, bag, recipe, taste and age, and both readings when they differ:
  "4.1 (logged as 4.3)". It shows under the mouse, on a tap near the mark, and with the arrow keys, which go by age. Another tap in the same place gives the next of the marks
  there. Marks at the same age and grind stand side by side, up to three.
- **Bags** of the coffee overlay each other. Each can be turned off, and picking one out dims the others.
- **Filters:** archetype, grinder, baseline ("Current burrs" at first, or an earlier one, or all) and feeding (Normal, Slow-fed or both; at first the one with more
  brews). New burrs without a brew yet leave it on the ones before. A filter shows only where there is something to choose, beside the chart where there is room and under it otherwise.
- **A trend line** for each baseline and feeding style on show ([rules](algorithms.md#trend-line)), and what it means in words, when that is more
  than chance: "About 0.1 finer every 4 days" ([rules](algorithms.md#drift-in-words)).
- **Events** stand at the age each bag on show had at that moment, if that is within its brews: a dashed line for Swap burrs and a pin for Adjust zero point.
- **Ground from frozen** brews are off at first. Turned on, they are hollow marks in the frozen color, and count for no trend.
- A table for screen readers lists the brews on show.

**Left out:** brews of undated bags, without a grind or a grinder, and deleted ones. A line under the chart counts them: "4 brews left out: no roast date".

**Empty.** "Log a few brews of one coffee to see its drift", or "Add a roast date to see drift" when that is all that is missing.

## Settings

| Page | Holds |
| --- | --- |
| **Bar** | Mode, temperature unit, currency for new bags, the bar's time zone |
| **Caffeine** | Daily limit, half-life, bedtime, bedtime cutoff, and the presets: add, edit, reorder, remove, and Restore defaults |
| **Appearance** | Theme (system, light or dark), sound, haptics, the time format (automatic, 12 hour or 24 hour, on this device), and the app icon on preview and dev builds |
| **Trash** | [Deleted brews and drinks](#trash), to restore |
| **Account** | Name, password, sessions, sign out, delete account |
| **Update** | The app's version, and new ones |
| **Users**, for admins | Users, whether registration is open or closed (`REGISTRATION` on the server sets it), invite links |
| **Backups**, for admins | Make, download and restore server backups |

### Trash

Every deleted brew and outside drink, by the day it was deleted, the last deleted first. A brew shows as it was logged, whatever became of its bag
and gear since. **Restore** brings one back at once, says so, and has Undo. A brew comes back with its weight and its caffeine, as with the Undo of Delete;
what was drunk of it is not listed on its own.

Nothing is removed automatically, and nothing can be removed here. Bags, coffees and gear never come here: they ask before they are deleted. Deleting
a bag or a brewer removes its deleted brews for good, so its question says how many are in the Trash.

**Empty.** "The trash is empty".

## First run

Every new account first chooses a mode, on a full screen: **How do you want to use Dial?**

- **Guided**: "One change at a time, with plain advice after each shot."
- **Streamlined**: "Every control and chart, straight away."

It can't be skipped, and says that it can be changed in Settings. It shows once the settings have synced and `mode` is null. A device that has not synced yet
behaves as Streamlined and does not ask.

The Bar then lists three steps, each done in any order or skipped: **Add your grinder**, **Add your brewer** and **Add your bag**. They disappear as they are done, and all of them once there is a bag and a brewer. A brew needs a
bag and a brewer; without a grinder it has no grind setting.

Each step has **Skip**, with Undo. A device keeps what was skipped to itself, so another device still offers the step until it is done or skipped there. With the
bag's step skipped, the empty Bar has "Open a new bag" instead.

## Platform

- **Offline.** Everything on every page works without a connection and syncs later, except accounts, users, backups and updates
  ([ADR 0003](decisions/0003-offline-and-protocol.md)). The sync indicator says when changes are waiting, and offers to discard
  one that a proxy or firewall keeps refusing.
- **Devices.** A responsive web app and installable PWA, and an Android app from the same code. iPhones use the PWA in Safari. Supported
  devices include foldables, folded and unfolded, upright and sideways: the iPhone Duo, whose cover is short and wide, and the Galaxy Z Fold 7,
  whose cover is tall and narrow. The layout follows the size of the page, never the device.
- **Accounts.** Several isolated accounts share one server, and a device can hold several at once. Each has one hidden bar
  ([ADR 0002](decisions/0002-bar-tenancy.md)). There is no sharing of any kind.
- **Keyboard**, on desktops: `B` brew, `C` add caffeine, `/` search the cellar, `1` `2` `3` the main pages, `Esc` closes the open view, `?` lists them.
  None acts while a field has focus. Settings → Appearance leads to the list where there is a mouse.
- **Accessibility.** Text contrast of at least 4.5:1, 3:1 for controls and marks, no meaning by color alone, every chart with a table, and reduced motion respected.
- **Numbers** use the device's locale for decimals and dates, and for times too unless Appearance says 12 or 24 hour. Weights are always in grams.

## Out of scope

Post-MVP. The schema leaves room for these and nothing more: no field, button or placeholder in v1.0.

- Dose-scaling pour-over recipe templates and staged audio pour guides
- Sharing bags or recipes between users
- Water profile tracking
- Reading bag labels with a camera or AI
- Teaching cards in Guided Mode, such as a salami-shot guide
- JSON or CSV export, and importing from iBrewCoffee
- NFC tags on canisters
- Bluetooth scales
- An MCP server or other AI connectors
- A native iOS app

Also out: user-assigned tag colors, waste accounting, notifications and reminders, and rich text.

Selecting several things at once is left out on purpose: Dial's lists are short.
