# 0005: The app shell

Status: accepted (2026-12-24, owner decision; foldables added 2026-12-25)

## Context

Dial has three main pages, Bar, Cellar and Insights, and one action, Brew. Bounce has the same shape. Catch has a dock at the bottom at every
width, Throw a navigation rail for a list of projects that grows.

## Decisions

**Phones have Catch's dock and pager.** Below 48rem a glass dock floats above the gesture bar with three icon tabs and a detached **Brew**
button. A sideways swipe moves between the pages (`MainPagePager`), and tabs replace history, so Back leaves the app.

**Desktops have Bounce's `SideDock`.** From 48rem the same dock stands at the left edge, with each page named under its icon and Brew below. Three
pages would leave a rail mostly empty. A phone on its side has it too (at least 560 px wide and less than 480 px tall): it has width to spare and no
height for a dock at the bottom.

**The Cellar's search floats above the dock**, beside the button of its filters, as Bounce's does on Trackers (2026-12-27): in reach of a thumb. It is there wherever the
dock is at the bottom, so also on a foldable that is open and upright, over the list and not over an open view beside it. Where the dock stands at the side there is a
mouse, or no height to spare, and the search stands over the list. Bounce has a panel of filters beside its dock there, which Dial's few filters do not need. While a keyboard is up the
search has the dock's place.

**The header is the siblings'**: a large title that becomes a glass pill when the page scrolls (`TabPageHeader`), with the sync indicator, Settings and the account
at the top right.

**Details open beside the page or over it.** Where the page is at least 644 × 480 px, a bag, coffee, grinder, brewer or brew opens in the split `DetailPane`; on
a phone, in a `BottomSheet`. What is open is in the address as a search parameter, so Back closes it and a reload keeps it. The pane stays as the dock
opens another page beside it; Back then closes it and returns to the page it was opened on. A sheet suits Dial's short
details, where Bounce covers the screen for a tracker's long one. 644 px is both panes at their narrowest: 280 for the page, 340 for the view and 24
between them. The siblings split from 672, which leaves out an iPhone Duo unfolded and held upright, at 669.

**On a phone a pull down closes an open view and Settings**, from anywhere in it while it is scrolled to the top, as in the siblings (2026-12-27). It
closes them as Close and Back do. What began as a scroll or a sideways swipe never turns into a pull. The siblings also close on a pull up at the bottom, which Dial
leaves out: its views are sheets that come from there. Forms and other small sheets are pulled at their grip alone, where nothing typed is under the finger.

**The size of the page decides the layout, in one place** (`lib/layout.ts`). It never asks for the device, its posture, a hinge or `screen`, which
browsers report differently or not at all, and which would say nothing about half a screen. Three things follow from it: whether the page splits,
whether the dock stands at the side, and whether the page is *short*. **Height decides that one**: with less than 640 px between the system's bars, the title
sits in the header's row from the start and the dock is lower. A folded Duo is as wide as other phones and much shorter, so width alone would
give it a phone's tall header. A larger system font needs more room, so the limits for splitting and for *short* grow with it: by as much
as a browser's setting enlarges the page, and by half as much as Android enlarges the text alone.

**A fold is a change of layout, not a new page.** A device reports two or three sizes on the way, some of no pose at all, so the layout waits until the size has
rested for 120 ms and then changes once. An open view is rendered into an element of its own, which moves between the sheet and the pane without being
mounted again. The keyboard is not a fold: while a field has the focus, a page that only gets shorter keeps its layout.

**The brew logger is a page**, `/brew`. It holds a timer and many fields, and must survive a reload and a locked phone. On a phone its Save takes the place of the dock's
Brew button, within reach of a thumb. Its draft and timer are kept on the device for each account.

**Motion is the family's**: `springs` and `curves` from the shared `motion.ts`, view transitions between other pages, and a bounce at the ends of a page or a scroller.
One that changes height, as a sheet does while the keyboard opens, stays still. Reduced
motion turns movement into short fades.

**A list moves only for what its user does.** Rows slide to their places when somebody adds, deletes or brings back one on this device (`SlidingList`,
`lib/slide.ts`). The siblings' cards also move for what sync brings; Dial's do not, so that nothing slides away under a finger because of another device.
Every write names its rows (`lib/ownChange.ts`), and only those can set a list in motion: not the first sync, a filter, a search or another page.

**Pages are neutral.** No card, page or view takes a color from what it shows ([branding](../branding.md)).

## Alternatives

- **CSS media queries alone.** The pane, the sheet, the dock and the header each change in script as well as in style, and would switch at different moments of
  a fold.
- **The Viewport Segments and Device Posture APIs**, to lay out around the hinge. Neither supported phone has a gap to avoid, and Safari has neither API.
- **The sheet and the pane each mounting the view**, as Bounce's screen and pane do. A fold would drop what was typed, or every field would have to be kept
  somewhere else.

## Consequences

- A fourth main page would need a fourth tab. History and Drift are tabs of Insights instead.
- New layouts start from the three answers of `lib/layout.ts` (`side:` and `short:` in CSS) before adding a media query. Every page is looked at in the sizes of
  `e2e/devices.ts`.
- Pages must not put a transform or filter on an ancestor of the fixed header or the dock.
- Guided Mode hides parts of pages and never a main page, so the dock is the same in both modes.
