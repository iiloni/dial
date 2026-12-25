/**
 * The page sizes of the supported devices, in CSS pixels, for tests and for looking at a page
 * (docs/rules/web-ui.md, "Sizes"). The app lays out by size alone, so these stand for the devices.
 *
 * iPhone Duo: https://webkit.org/blog/18486/webkit-features-for-safari-27-1/. The Fold's are its
 * whole screen, and approximate.
 */
export type PageSize = { width: number; height: number };

/** An iPhone Duo in Safari. Its cover is short and wide. */
export const DUO = {
  folded: { width: 382, height: 580 },
  foldedSideways: { width: 594, height: 368 },
  unfolded: { width: 669, height: 867 },
  unfoldedSideways: { width: 951, height: 585 },
  /** One of two apps side by side. */
  half: { width: 385, height: 571 },
} satisfies Record<string, PageSize>;

/** The same from the Home Screen, which has the whole screen and the safe areas in it. */
export const DUO_APP = {
  folded: { width: 466, height: 678 },
  unfolded: { width: 669, height: 951 },
} satisfies Record<string, PageSize>;

/** Reported on the way between poses, and no pose of its own. */
export const DUO_BETWEEN: PageSize = { width: 466, height: 498 };

/** A Galaxy Z Fold 7. Its cover is tall and narrow. */
export const FOLD = {
  folded: { width: 412, height: 960 },
  foldedSideways: { width: 960, height: 412 },
  unfolded: { width: 750, height: 832 },
  unfoldedSideways: { width: 832, height: 750 },
  half: { width: 375, height: 832 },
} satisfies Record<string, PageSize>;

export const DESKTOP: PageSize = { width: 1440, height: 900 };

/** Every size to look at a page at, by name. */
export const PAGE_SIZES: Record<string, PageSize> = {
  ...named('duo', DUO),
  ...named('duo-app', DUO_APP),
  ...named('fold', FOLD),
  phone: { width: 393, height: 852 },
  tablet: { width: 820, height: 1180 },
  desktop: DESKTOP,
};

function named(prefix: string, sizes: Record<string, PageSize>) {
  return Object.fromEntries(
    Object.entries(sizes).map(([name, size]) => [`${prefix}-${name}`, size]),
  );
}
