import { beforeEach, expect, it } from 'vitest';
import { returnSearch, validateMainSearch } from './pageView';

const BAG = '0199f2aa-0000-7000-8000-000000000001';

beforeEach(() => localStorage.clear());

it('keeps a page’s own tabs and what is open, and drops the rest', () => {
  const cellar = validateMainSearch('/cellar');
  expect(cellar({ view: 'gear', bag: BAG, utm: 'x' })).toEqual({ view: 'gear', bag: BAG });
  expect(cellar({ view: 'history' })).toEqual({});
  expect(validateMainSearch('/')({ view: 'gear' })).toEqual({});
});

it('gives the first tab one address, the page’s own', () => {
  expect(validateMainSearch('/cellar')({ view: 'beans' })).toEqual({});
  expect(validateMainSearch('/insights')({ view: 'caffeine' })).toEqual({});
});

it('comes back to the tab this device left a page on', () => {
  expect(returnSearch('/insights')).toEqual({});
  localStorage.setItem('dial-view:insights', JSON.stringify('drift'));
  expect(returnSearch('/insights')).toEqual({ view: 'drift' });
  localStorage.setItem('dial-view:insights', JSON.stringify('a tab that is gone'));
  expect(returnSearch('/insights')).toEqual({});
  expect(returnSearch('/')).toEqual({});
});
