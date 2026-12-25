import type { BrewSearch } from './brewSearch';
import { trimPath } from './dockState';

export const BREW_PATH = '/brew';
export const isBrewPath = (pathname: string) => trimPath(pathname) === BREW_PATH;

const FIELDS = ['bag', 'brewer', 'from', 'edit'] as const satisfies (keyof BrewSearch)[];
/** Whether two addresses of the logger are of the same brew. */
export const isSameBrew = (a: BrewSearch, b: BrewSearch) =>
  FIELDS.every((field) => a[field] === b[field]);
export const isEmptyBrew = (brew: BrewSearch) => isSameBrew(brew, {});
