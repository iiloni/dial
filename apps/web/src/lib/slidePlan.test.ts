import { describe, expect, it } from 'vitest';
import { type Place, planSlide } from './slidePlan';

type Day = [name: string, ...rows: string[]];

/** Days of rows, 100 px a row under a heading of 50, as a list on a page lays them out. */
function page(days: Day[], { from = 0 } = {}) {
  const places = new Map<string, Place>();
  let top = from;
  for (const [day, ...rows] of days) {
    const card = rows.length * 100;
    places.set(day, { key: day, parent: null, top, bottom: top + 50 + card, card });
    rows.forEach((key, index) => {
      const at = top + 50 + index * 100;
      places.set(key, { key, parent: day, top: at, bottom: at + 100, card: null });
    });
    top += 50 + card;
  }
  return places;
}
const plan = (was: Map<string, Place>, is: Map<string, Place>, own: string[], height = 1000) => {
  const found = planSlide(was, is, { isOwn: (key) => own.includes(key), height });
  return found && { ...found, shifts: [...found.shifts], cards: [...found.cards] };
};
const NOTHING = { shifts: [], cards: [], arriving: [], leaving: [] };

describe('planSlide', () => {
  const was = page([
    ['today', 'a', 'b', 'c'],
    ['yesterday', 'd'],
  ]);

  it('closes up behind a row that was deleted, and opens again for its undo', () => {
    const is = page([
      ['today', 'a', 'c'],
      ['yesterday', 'd'],
    ]);
    expect(plan(was, is, ['b'])).toEqual({
      ...NOTHING,
      // `d` goes along with its day.
      shifts: [
        ['c', 100],
        ['yesterday', 100],
      ],
      cards: [['today', 100]],
      leaving: ['b'],
    });
    expect(plan(is, was, ['b'])).toEqual({
      ...NOTHING,
      shifts: [
        ['c', -100],
        ['yesterday', -100],
      ],
      cards: [['today', -100]],
      arriving: ['b'],
    });
  });

  it('takes a day away with its last row, and brings it back as one', () => {
    const is = page([['today', 'a', 'b', 'c']]);
    expect(plan(was, is, ['d'])).toEqual({ ...NOTHING, leaving: ['yesterday'] });
    expect(plan(is, was, ['d'])).toEqual({ ...NOTHING, arriving: ['yesterday'] });
  });

  it('moves nothing for what somebody else or a filter did', () => {
    const is = page([['yesterday', 'd']]);
    expect(plan(was, is, [])).toBeNull();
    // Rated here a moment ago, which has nothing to do with it.
    expect(plan(was, is, ['d'])).toBeNull();
    expect(
      plan(
        was,
        page([
          ['today', 'a', 'c'],
          ['yesterday', 'd'],
        ]),
        ['c'],
      ),
    ).toBeNull();
  });

  it('moves a row that was given another place', () => {
    const is = page([
      ['today', 'b', 'a', 'c'],
      ['yesterday', 'd'],
    ]);
    expect(plan(was, is, ['a'])).toEqual({
      ...NOTHING,
      shifts: [
        ['b', 100],
        ['a', -100],
      ],
    });
  });

  it('brings along what was too far away to be drawn', () => {
    const is = page([
      ['today', 'a', 'c'],
      ['yesterday', 'd'],
      ['older', 'e'],
    ]);
    expect(plan(was, is, ['b'])?.shifts).toEqual([
      ['c', 100],
      ['yesterday', 100],
      ['older', 100],
    ]);
  });

  it('leaves alone what is not on the screen before or after', () => {
    const is = page([
      ['today', 'a', 'c'],
      ['yesterday', 'd'],
    ]);
    expect(plan(was, is, ['b'], 240)).toEqual({
      ...NOTHING,
      shifts: [['c', 100]],
      cards: [['today', 100]],
      leaving: ['b'],
    });
    expect(plan(was, is, ['b'], 90)).toMatchObject({ shifts: [], leaving: [] });
  });

  it('measures by the screen when the page scrolls back at its end', () => {
    // Everything above comes down by the height of the row that is gone.
    const is = page([['today', 'a', 'b', 'c']], { from: 0 });
    const scrolled = page(
      [
        ['today', 'a', 'b', 'c'],
        ['yesterday', 'd'],
      ],
      { from: -150 },
    );
    expect(plan(scrolled, is, ['d'])).toEqual({
      ...NOTHING,
      shifts: [['today', -150]],
      leaving: ['yesterday'],
    });
  });

  it('leaves no copy behind of a row whose group moves', () => {
    const is = page([
      ['yesterday', 'd'],
      ['today', 'a', 'c'],
    ]);
    expect(plan(was, is, ['b', 'today'])?.leaving).toEqual([]);
  });

  it('fades a row out of one day and into another', () => {
    const is = page([
      ['today', 'a', 'b'],
      ['yesterday', 'c', 'd'],
    ]);
    expect(plan(was, is, ['c'])).toMatchObject({ arriving: ['c'], leaving: ['c'] });
    expect(plan(was, is, ['c'])?.shifts).not.toContainEqual(['c', expect.anything()]);
  });
});
