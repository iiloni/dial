# 0005: The app shell

Status: accepted (2026-12-24, owner decision)

## Context

Dial has three main pages, Bar, Cellar and Insights, and one action, Brew. Bounce has the same shape. Catch has a dock at the bottom at every
width, Throw a navigation rail for a list of projects that grows.

## Decisions

**Phones have Catch's dock and pager.** Below 48rem a glass dock floats above the gesture bar with three icon tabs and a detached **Brew**
button. A sideways swipe moves between the pages (`MainPagePager`), and tabs replace history, so Back leaves the app.

**Desktops have Bounce's `SideDock`.** From 48rem the same dock stands at the left edge, with each page named under its icon and Brew below. Three
pages would leave a rail mostly empty.

**The header is the siblings'**: a large title that becomes a glass pill when the page scrolls (`TabPageHeader`), with the sync indicator, Settings and the account
at the top right.

**Details open beside the page or over it.** Where the screen is at least 672 × 480 px, a bag, coffee, grinder, brewer or brew opens in the split `DetailPane`; on
a phone, in a `BottomSheet`. What is open is in the address as a search parameter, so Back closes it and a reload keeps it. A sheet suits Dial's short
details, where Bounce covers the screen for a tracker's long one.

**The brew logger is a page**, `/brew`. It holds a timer and many fields, and must survive a reload and a locked phone. On a phone its Save takes the place of the dock's
Brew button, within reach of a thumb. Its draft and timer are kept on the device for each account.

**Motion is the family's**: `springs` and `curves` from the shared `motion.ts`, view transitions between other pages, and a bounce at the ends of a page. Reduced
motion turns movement into short fades.

**Pages are neutral.** No card, page or view takes a color from what it shows ([branding](../branding.md)).

## Consequences

- A fourth main page would need a fourth tab. History and Drift are tabs of Insights instead.
- Pages must not put a transform or filter on an ancestor of the fixed header or the dock.
- Guided Mode hides parts of pages and never a main page, so the dock is the same in both modes.
