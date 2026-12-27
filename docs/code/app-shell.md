# The app shell: where the code is

The dock, the three main pages, the header, the open view and Settings' frame. Decision: [ADR 0005](../decisions/0005-app-shell.md). Rules, sizes and
the shared parts: [web-ui.md](../rules/web-ui.md). Paths are in `apps/web/src`.

Start in `components/AppShell/AppShell.tsx`, which `routes/_app.tsx` shows around every signed-in page. Most of it is Bounce's, which has the
same shape. It also holds what sync needs on every page, `SyncHost` ([sync.md](sync.md)).

| File | Has |
| --- | --- |
| `lib/layout.ts` | The one decision about the layout: `split`, `side` and `short`, from the size of the page. It waits for a fold to rest, leaves the keyboard out, and sets `data-dock-side` and `data-short` on `<html>` for `side:` and `short:` |
| `components/Dock` | `Dock` along the bottom and `SideDock` at the left. On `/brew` the first has Back and Save; in Settings, its page picker |
| `components/MainPagePager` | Draws Bar, Cellar and Insights and slides between them. It mounts the next page while a finger drags, so their routes draw nothing |
| `lib/dockState.ts`, `lib/pageView.ts` | The main pages, and the tabs inside them |
| `components/PageHeader`, `components/Page` | The title, the sync indicator, Settings and the account, and the page's column. The title keeps clear of the toolbar by `--header-tools` and, where the indicator has its words, `--header-tools-worded` |
| `components/DetailHost`, `lib/detailView.ts` | What the address opens, in `DetailPane` or `SheetFrame` |
| `lib/splitView.ts` | The widths of the page and the pane, and `paneReveal`, which everything beside a sliding pane follows |
| `lib/pageTransition.ts` | The slide between other pages, as view transitions. `styles.css` draws them |
| `lib/backButton.ts` | Android's Back: what is open closes first, newest first, and a main page leaves the app |
| `lib/useSwipeToDismiss.ts`, `lib/settingsSwipe.ts` | The pull down that closes an open view (`SheetFrame`'s `pull`) and Settings (`Page`'s `onPull`) on a phone, from anywhere in it while it is scrolled to the top |
| `lib/scrollBounce.ts` | The bounce of a page or a sheet that is flung into its top or bottom, and not of one that changes height |
| `components/SlidingList`, `lib/slide.ts` | The movement of a list after a change of the user's own. `lib/slidePlan.ts` decides what moves, without a browser; `lib/ownChange.ts` knows whose change it was, from `write()` |
| `components/PressButton`, `lib/press.ts` | How a row shrinks under a finger, and lets go once it scrolls or swipes |
| `components/Collapse` | What folds, after Throw's |
| `lib/shortcuts.ts`, `components/KeyboardShortcuts` | Keyboard shortcuts, which leave fields and dialogs alone; the ones that work on every page, and the list behind `?` |
| `components/ModeQuestion` | Guided or Streamlined, asked before anything else |

## Adding to it

- **A main page's content.** Write it in `routes/_app/-pages/<Name>Page.tsx`, inside `Page`. The pager mounts a page before it is open: read the tab from
  `usePageView`, not from the address, and start nothing on mount that should wait for a visit.
- **A tab in a main page.** Add its name to `PAGE_VIEWS` (`lib/pageView.ts`) and its panel to the page's `PageTabs`. The first tab has no `view` in the address.
  Leave a tab out of `tabs` to hide it.
- **What a kind of address opens.** In `components/DetailHost/detailViews.tsx`, add the kind to `DETAIL_VIEWS` with `lazy(() => import(…))`. The component gets the `id` and
  returns a `DetailView`, as `BagView` does; it returns `MissingDetail` once its rows have loaded without it. Open one with `openDetail({ kind, id })` from an event handler and
  close with `closeDetail()`. Opening one from another takes its place, so Back closes both at once.
  A main page opened beside it, from the dock or by shortcut (`lib/openTab.ts`), keeps it open.
- **A sheet.** Render `BottomSheet` with `open` and `onOpenChange` where it is used, with the buttons that finish it in `footer`. A sheet can open over an open
  view. It is not in the address, so nothing in it should need to survive a reload.
- **Another page.** Add the route under `routes/_app/`, wrap it in `Page`, and give it a place in `PAGE_ORDER` (`lib/pageTransition.ts`) so it slides the right
  way. The dock shows Back there by itself.
- **A page of Settings.** Add it to `SETTINGS_PAGES` (`lib/settings.ts`) and its route under `routes/_app/settings/`. The list and the picker follow.
- **The brew logger.** Return `BrewFrame` with `timer` ([brew-timer.md](brew-timer.md)) and `action`, a memoized `{ label, onPress, disabled }`. It puts them where the layout has room.
- **A shortcut.** `useShortcut('c', action)`, in `KeyboardShortcuts` when it works on every page, and a line in `SHORTCUTS` for the list. `B` and the dock's Brew are in `lib/startBrew.ts` ([bar.md](bar.md)). `/` searches the Cellar from any page (`lib/cellarSearch.ts`).
- **Something else that opens over a page.** Android's Back has to close it: `useBackHandler(open, close)`. Sheets, dialogs, menus and popovers do it already.
- **A field with its own Escape.** Mark it with `OWN_ESCAPE` (`lib/ownEscape.ts`) while it has something to undo, or the sheet it is in closes instead.

## What depends on what

- **An open view is mounted once.** `DetailHost` renders it by a portal into an element of its own and moves that element into the sheet or the pane. A moved element
  loses its focus and scroll, so both are put back after. The scroll goes by what was in sight, not by pixels, and is followed all along (`lib/keepScroll.ts`),
  because the sizes on the way of a fold cut it before the layout changes. Events in the view bubble in React to `DetailHost`, not to the
  sheet, which is why `SheetFrame` checks the DOM before it takes a press for one outside.
- **What opened over the pane stays in front of it as a phone folds.** Of two dialogs the one that came last is in front and has the touches, the focus and
  Escape, so the sheet that takes the pane's place is only drawn there while a form or a question is open (`SheetFrame`'s `behind`), and becomes a dialog once
  that has closed. `e2e/fold-dialogs.spec.ts` checks it.
- **The grip over an open view gets no touches of its own.** React gives a portal's container listeners for taps, and Chromium hands a touch that lands
  beside such an element to it. So the pull listens to the whole sheet, by the DOM's own events, and the grip only takes a mouse there.
- **A pull that closes Settings moves its content, header, dock and bottom blur by one offset** (`settingsDragY`), because nothing above what is fixed may have a transform.
- **Nothing above the header, the dock or the pane may have a transform, a filter or `will-change`.** They are fixed, and their glass blurs what is behind them. The
  pager moves pages, not their headers: each draws its header into a host outside the moving part.
- **The column takes its width beside the pane at once** and the page glides there (`usePaneGlide` in `Page`), so it lays out once and not on every frame.
- **The first question shows only once the server has said that nobody chose** (`useModeUnchosen` in `lib/userSettings.ts`): a device that has not synced
  doesn't know, and must not ask. It lies over the app, which goes on under it, and waits for a brew that is on its way.
- **A search over the dock takes the dock's place while a keyboard is up** (`BottomSearchBar`, `dockYields` in `lib/dockScroll.ts`), or a folded iPhone Duo would show
  nothing of what is found. `useKeyboardUp` knows both kinds of keyboard: one that covers the page and one that makes it shorter.
- `--dock-space`, `--bottom-search`, `--page-bottom`, `--dock-inline-space` and `--detail-pane` (`styles.css`) are the room the fixed parts take. Use them rather than numbers.

`e2e/shell.spec.ts` folds the app with a view open and checks that every control is in reach at each size of `e2e/devices.ts`.
