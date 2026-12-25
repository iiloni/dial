import { expect, it } from 'vitest';
import { matchesSearch } from './searchText';
import { knownTexts, suggestionsFor } from './suggestions';

it('finds every word, in any order and however it is written', () => {
  const coffee = ['Finca Río', null, 'Black tea'];
  for (const query of ['', '  ', 'rio', 'RÍO finca', 'tea fin', 'black  tea'])
    expect(matchesSearch(query, coffee)).toBe(true);
  for (const query of ['kenya', 'rio kenya']) expect(matchesSearch(query, coffee)).toBe(false);
});

it('offers what the bar has, by the start of any word', () => {
  const known = knownTexts([
    'Corner Roastery',
    'corner roastery',
    null,
    'Lantern Coffee',
    'Harbor',
  ]);
  expect(known).toEqual(['Corner Roastery', 'Harbor', 'Lantern Coffee']);
  expect(suggestionsFor('co', known)).toEqual(['Corner Roastery', 'Lantern Coffee']);
  expect(suggestionsFor('orner', known)).toEqual([]);
  // What is there in full needs no offer.
  expect(suggestionsFor('harbor', known)).toEqual([]);
  expect(suggestionsFor(' ', known)).toEqual([]);
});
