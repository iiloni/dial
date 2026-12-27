---
paths:
  - "apps/web/src/**"
---

# The web app's interface

- Style with Tailwind utilities and the tokens in `apps/web/src/styles.css`. Tokens already handle dark
  mode via `light-dark()`, so avoid `dark:` variants. `docs/branding.md` lists every color and what it is
  for, and `styles.test.ts` measures what it promises: a new color goes into both.
- Design for touch first: no hover-only controls on mobile widths, and targets at least 44 px tall. The
  app draws edge to edge, so pad fixed UI with the `--safe-*` tokens, and what is in a page's column with
  `--page-safe-left` and `--page-safe-right`.
- **Dial's sizes are the siblings'.** A button, a field, a stepper or a single line that can be pressed is 44 px (`h-11`,
  `min-h-11`) with `text-sm`, a row with two lines `min-h-14`. Only what is used with damp hands is larger: the logger's steppers
  (`large`), the timer's buttons, Save and the tastes, at least 56 px.
- **Android's font size enlarges text alone**, and a browser's enlarges every `rem`. Give what holds text a `min-h`, not an `h`,
  unless it has room to spare. Where text must fit a width, divide by `--text-zoom`, as the timer's digits do; where a container's
  width decides how words are laid out, ask in `rlh`, which grows with both, and not in `rem`.
- **Lay out by the size of the page**, never by the device, its posture or `screen`. Take `split`, `side` and
  `short` from `useLayoutMode()` (`lib/layout.ts`), and `side:` and `short:` in classes, before reaching for `md:`.
  See "Sizes" below.
- **Folding must keep everything.** What differs between layouts is classes, or an element added or left out;
  the parts that hold state, such as a form, a field or a timer, keep their place in the tree. Give a control that is
  drawn anew in another layout a `data-focus-key`, the same one in both, and it takes the focus over.
- Use the shared parts below rather than a new one, and add to them when a second feature needs the same thing.
- Controls appear only when they are usable. Do not add UI that advertises capability.
- Feature components go in `apps/web/src/components/<Name>/<Name>.tsx` with a `<Name>.test.tsx` next to
  them.
- **An open view and Settings are pulled down to close** (`lib/useSwipeToDismiss.ts`). Fields keep their touches by themselves; a control
  there with a drag or a hold of its own needs `touch-none` or `data-no-pull`, and what opens over the page without a dialog's or a menu's role `data-blocks-pull`.
- Motion uses the presets in `apps/web/src/lib/motion.ts` and respects reduced motion.
- The production server's content security policy (`apps/server/src/lib/securityHeaders.ts`) blocks
  scripts, frames and requests to other origins that work on the dev server.
- Also run the affected E2E cases in Firefox when changing navigation, scrolling, fixed or sticky layers,
  focus, keyboard handling or browser APIs with different engine support (`docs/ci.md`, "Targeted Firefox
  testing").
- For visual rendering bugs, verify painted frames rather than computed CSS alone.

## Sizes

Look at every page you change in each of these, in light and dark, and once with a large font and with reduced
motion: Android's at 1.3 and 2 times (`zoomText`, `e2e/textZoom.ts`). `e2e/devices.ts` has the list for tests. The Duo's are from WebKit's notes on Safari 27.1; the Fold's are its whole
screen, and approximate.

| Pose | iPhone Duo, in Safari | Galaxy Z Fold 7 |
| --- | --- | --- |
| Folded, upright | 382 × 580 | 412 × 960 |
| Folded, sideways | 594 × 368 | 960 × 412 |
| Unfolded, upright | 669 × 867 | 750 × 832 |
| Unfolded, sideways | 951 × 585 | 832 × 750 |
| Unfolded, two apps side by side | 385 × 571 | 375 × 832 |

From the Home Screen a Duo has its whole screen, 466 × 678 folded and 669 × 951 unfolded, with safe areas in it: try an inset on
each side in turn. Add a phone (393 × 852), a tablet (820 × 1180) and a desktop (1440 × 900).

- On 382 × 580 the title, the content and the dock fit together, a sheet keeps its buttons in reach (`footer`), and
  `/brew` shows the timer and Save at once. On 594 × 368 nothing is cut off or out of reach.
- A fold reports two or three sizes, one of them no pose (466 × 498). Nothing may flash on the way: change the layout
  through `lib/layout.ts`, which waits for the size to rest.
- The keyboard makes a page shorter on Android. That is not a fold, and `lib/layout.ts` leaves it out.

## Shared parts

In `apps/web/src/components`. [The app shell's map](../code/app-shell.md) says how to add a page, a tab, a view or a sheet.

| For | Use |
| --- | --- |
| A page | `Page` with its title; `BrewFrame` for the brew logger |
| Tabs inside a main page | `PageTabs` with `usePageView` |
| An open bag, coffee, grinder, brewer or brew | `DetailView`, with `DeleteButton` and then the pencil in its `actions` |
| Something short to fill in or pick | `BottomSheet`, its buttons in `footer` |
| A question before what cannot be undone | `ConfirmDialog`. What can be undone gets a toast with Undo instead |
| Nothing to show yet | `EmptyState`, in the spec's words, with the button that fills it |
| One subject of a page or a view | `SectionCard`; `flush` for rows or a chart |
| A row in a list | `ListRow`; in Settings, `SettingsRow` in a `SettingsSection`, `roomy` when its control needs a line of its own on a phone |
| A row or a card that is pressed as a whole | `ListRow`, or `PressButton` for one of another shape: it shrinks under a finger |
| A list that the user adds to and deletes from | `SlidingList` around it, with `data-slide` on each row's wrapper and each group. Only their own changes move it |
| A part that folds | `Collapse`, with its line or space inside it. Its content is not mounted while closed |
| A form in a sheet | `Field` around each input, `useDraft` for what is typed, `FormError`, and `FormActions` in `footer` (`FormParts`) |
| A number | `Stepper`, `large` in the brew logger, `signed` for a difference; `OptionalStepper` where it can be left empty |
| A sheet whose form starts afresh each time | `EachOpening` around it, and `useOnce` (`lib/useOnce.ts`) for what finishes it |
| A time of day | `lib/clock.ts`, with `useHour12` in the component, so that it follows the time format of Appearance |
| How many servings | `ServingsStepper` |
| A date | `DateField` |
| Something on or off in a form | `SwitchField` |
| Some of several choices | `ChoicePills` |
| A list of short texts | `ChipsField` |
| Texts the bar has already, while typing | `Suggestions` |
| Searching and filtering a list | `SearchBar` where the dock is at the side and `BottomSearchBar`, over the dock, elsewhere, or `FilterButton` where there is no search, `FilterSheet`, and `Narrowed`, which says how much is shown and has a chip for each filter that is on |
| Facts in an open view | `DetailRows`, `NotesCard` |
| One of two to four choices | `SegmentedChoice` |
| One of a long list | `SearchList` in a `BottomSheet` |
| On or off | `ui/switch` in a `SettingsRow` |
| A list the user puts in order | `ReorderList`, with Move up and Move down in each row's menu too |
| A short fact, such as freshness | `Badge`, always with words |
| A brew in a list, and the last few of something | `BrewRow`, `LatestBrews` |
| How a brew tasted, and its stars | `TasteMark`, and `TasteQuestion` to ask; `Rating` |
| A chart | The parts in `Chart` and `lib/chartScale.ts`, always with its `ChartTable` |
| Something done that can be undone | `undoToast` (`lib/undoToast.ts`) |
| A shortcut for holding a button | `useHold` (`lib/useHold.ts`), with another button beside it that does the same |
| An icon alone | `IconButton`, which names it and shows a hint |
