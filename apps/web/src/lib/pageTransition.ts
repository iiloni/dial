import { BREW_PATH } from './brewPage';
import { TAB_PATHS, tabPathOf, trimPath } from './dockState';
import { layoutMode } from './layout';
import { isSettingsPath, SETTINGS_PAGES } from './settings';

/**
 * The view transition types a navigation can take (styles.css draws them): `forward` and
 * `back` slide the page a short way in the direction of travel while cross-fading, as the
 * siblings' do.
 */
export type PageTransition = 'forward' | 'back';

type Location = { pathname: string };

/** Every page from left to right, so moving between two slides the right way. */
const PAGE_ORDER: readonly string[] = [
  ...TAB_PATHS,
  BREW_PATH,
  ...SETTINGS_PAGES.map(({ path }) => path),
];

const orderOf = (pathname: string) => PAGE_ORDER.indexOf(trimPath(pathname));

function matches(query: string) {
  return typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
}

/**
 * The view transition for a navigation, or false for none. The three main pages slide side by
 * side on the pager's own spring (`MainPagePager`), as a swipe moves them, except with reduced
 * motion, where the pager jumps and the transition's short cross-fade stands in. Beside a dock at
 * the left, Settings' list of pages stays put while the page beside it changes in place, as do a redirect
 * (`/settings`) and a page with no place in the order.
 */
export function pageTransition(from: Location | undefined, to: Location): [PageTransition] | false {
  const before = from ? orderOf(from.pathname) : -1;
  const after = orderOf(to.pathname);
  if (!from || before < 0 || after < 0 || before === after) return false;
  if (
    tabPathOf(from.pathname) &&
    tabPathOf(to.pathname) &&
    !matches('(prefers-reduced-motion: reduce)')
  )
    return false;
  if (isSettingsPath(from.pathname) && isSettingsPath(to.pathname) && layoutMode.get().side)
    return false;
  return [after > before ? 'forward' : 'back'];
}

/**
 * The router's `defaultViewTransition`. An engine without transition types gets no page
 * transitions at all, rather than the router's default cross-fade of every navigation.
 */
export const pageViewTransition = (globalThis.CSS?.supports?.(
  'selector(:active-view-transition-type(a))',
) ??
  false) && {
  types: ({ fromLocation, toLocation }: { fromLocation?: Location; toLocation: Location }) =>
    pageTransition(fromLocation, toLocation),
};
