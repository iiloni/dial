import type { Bag, BrewLog, BurrZeroEvent, Coffee, Grinder } from '@dial/shared';
import { describe, expect, it } from 'vitest';
import { bagTexts, baselineText, leftOutText, shownText, trendTexts } from './driftText';
import {
  type DriftChoice,
  type DriftRows,
  driftMarks,
  driftSubject,
  driftView,
  NO_CHOICE,
} from './driftView';

const coffee = (id: string) => ({ id, name: id }) as Coffee;
const bag = (id: string, roastDate: string | null = '2026-11-01', coffeeId = 'kenya') =>
  ({ id, coffeeId, roastDate }) as Bag;
const grinder = (id: string, changes: Partial<Grinder> = {}) =>
  ({
    id,
    name: id,
    scaleMin: 0,
    scaleMax: 50,
    scaleStep: 0.5,
    scaleDirection: 'lower_is_finer',
    ...changes,
  }) as Grinder;

/** A brew on a day of November, at noon. */
const brew = (day: number, grindSetting: number | null, changes: Partial<BrewLog> = {}) =>
  ({
    id: `${changes.bagId ?? 'one'} ${day} ${grindSetting}`,
    brewedAt: `2026-11-${String(day).padStart(2, '0')}T12:00:00.000Z`,
    bagId: 'one',
    coffeeId: 'kenya',
    grinderId: 'niche',
    archetype: 'espresso',
    grindSetting,
    slowFed: false,
    groundFrozen: false,
    freezeIntervalId: null,
    tasteBucket: 'balanced',
    deletedAt: null,
    ...changes,
  }) as BrewLog;
const event = (day: number, zeroOffsetDelta?: number) =>
  ({
    id: `event ${day}`,
    grinderId: 'niche',
    eventType: zeroOffsetDelta === undefined ? 'swap_burrs' : 'adjust_zero',
    occurredAt: `2026-11-${String(day).padStart(2, '0')}T06:00:00.000Z`,
    zeroOffsetDelta: zeroOffsetDelta ?? null,
    burrLabel: null,
    note: null,
  }) as BurrZeroEvent;

const rows = (brews: BrewLog[], changes: Partial<DriftRows> = {}): DriftRows => ({
  brews: [...brews].sort((a, b) => (a.brewedAt < b.brewedAt ? 1 : -1)),
  bags: [bag('one'), bag('two', '2026-11-03'), bag('undated', null), bag('other', null, 'peru')],
  coffees: [coffee('kenya'), coffee('peru')],
  grinders: [grinder('niche'), grinder('hand')],
  ...changes,
});

function look(brews: BrewLog[], choice: Partial<DriftChoice> = {}, events: BurrZeroEvent[] = []) {
  const all = { ...NO_CHOICE, ...choice };
  const subject = driftSubject(rows(brews), all);
  if (!subject) throw new Error('No subject');
  const marks = driftMarks(subject, events, [], 'UTC');
  return { subject, marks, view: driftView(marks, all) };
}

describe('the subject', () => {
  it('is what was brewed last, of what the chart can show', () => {
    const brews = [
      brew(8, 10),
      brew(9, 20, { grinderId: 'hand', archetype: 'pour_over' }),
      brew(10, 9, { groundFrozen: true }),
      brew(12, 9, { bagId: 'other', coffeeId: 'peru' }),
    ];
    const { subject } = look(brews);
    expect(subject.coffee.id).toBe('kenya');
    expect(subject.grinder?.id).toBe('hand');
    expect(subject.archetype).toBe('pour_over');
    // The others can still be picked, the last brewed first.
    expect(subject.coffees.map(({ id }) => id)).toEqual(['peru', 'kenya']);
    expect(subject.grinders.map(({ id }) => id)).toEqual(['niche', 'hand']);
    expect(look(brews, { grinderId: 'niche' }).subject.archetypes).toEqual(['espresso']);
    // What is not there any more is as good as not picked.
    expect(look(brews, { coffeeId: 'gone', grinderId: 'gone' }).subject.grinder?.id).toBe('hand');
  });

  it('counts what has no place, once each, and tells an undated bag from the rest', () => {
    const { subject } = look([
      brew(8, 10),
      brew(9, 10, { bagId: 'undated' }),
      brew(10, 10, { bagId: 'undated' }),
      brew(9, null),
      brew(9, null, { grinderId: null }),
      brew(11, null, { deletedAt: '2026-11-11T13:00:00.000Z' }),
      // On another grinder, so not left out of this chart.
      brew(7, null, { grinderId: 'hand' }),
    ]);
    expect(subject.leftOut).toEqual({ date: 2, grind: 1, grinder: 1, deleted: 1 });
    expect(leftOutText(subject.leftOut)).toBe(
      '5 brews left out: 2 no roast date, 1 no grind, 1 no grinder, 1 deleted',
    );
    const undated = look([brew(9, 10, { bagId: 'undated' })]).subject;
    expect(undated).toMatchObject({ brews: [], grinder: null, undatedBagId: 'undated' });
    expect(leftOutText(undated.leftOut)).toBe('1 brew left out: no roast date');
    expect(leftOutText({ date: 0, grind: 0, grinder: 0, deleted: 0 })).toBeNull();
  });

  it('is none before the first brew, or with only deleted ones', () => {
    expect(driftSubject(rows([]), NO_CHOICE)).toBeNull();
    const deleted = brew(9, 10, { deletedAt: '2026-11-09T13:00:00.000Z' });
    expect(driftSubject(rows([deleted]), NO_CHOICE)).toBeNull();
  });
});

describe('the view', () => {
  it('opens on the current burrs, with readings on their last zero point', () => {
    const brews = [brew(8, 10), brew(9, 10), brew(14, 10), brew(16, 12)];
    const events = [event(12), event(15, 1.5)];
    const { view, marks } = look(brews, {}, events);
    expect(view.baselines).toEqual([1, 0]);
    expect(view.marks.map(({ raw, adjusted }) => [raw, adjusted])).toEqual([
      [12, 12],
      [10, 11.5],
    ]);
    expect(view.marks[0]?.age).toBe(15.5);
    // The swap came before the first brew on show.
    expect(view.events.map(({ event, age }) => [event.eventType, age])).toEqual([
      ['adjust_zero', 14.25],
    ]);
    const all = look(brews, { baseline: 'all' }, events).view;
    expect(all.marks).toHaveLength(4);
    expect(all.events).toHaveLength(2);
    const dates = { zone: 'UTC', today: '2026-11-20' };
    expect(baselineText(0, marks.swaps, dates)).toBe('Burrs until Nov 12');
    expect(baselineText(1, marks.swaps, dates)).toBe('Current burrs');
  });

  it('shows the burrs before new ones that have no brews yet', () => {
    const { view } = look([brew(8, 10)], {}, [event(12)]);
    expect(view).toMatchObject({ baseline: 0, baselines: [0] });
    expect(view.marks).toHaveLength(1);
  });

  it('keeps to the burrs that were picked when others follow', () => {
    const brews = [brew(8, 10), brew(14, 11), brew(20, 12)];
    const events = [event(12), event(18)];
    const shown = (baseline: string) =>
      look(brews, { baseline }, events).view.marks.map(({ raw }) => raw);
    expect(shown('event 12')).toEqual([10]);
    expect(shown('event 18')).toEqual([11]);
    expect(shown('current')).toEqual([12]);
    expect(shown('gone')).toEqual([12]);
  });

  it('never opens on what is hidden, when other brews could show', () => {
    const slow = [9, 10, 11].map((day) => brew(day, 9, { slowFed: true, groundFrozen: true }));
    const { view } = look([brew(8, 10), ...slow]);
    expect(view.feeding).toBe('normal');
    expect(view.marks).toHaveLength(1);
    const swapped = look([brew(8, 10), brew(14, 9, { groundFrozen: true })], {}, [event(12)]);
    expect(swapped.view).toMatchObject({ baseline: 0, baselines: [1, 0] });
    expect(look(slow).view).toMatchObject({ feeding: 'slow', frozenCount: 3 });
  });

  it('takes no event of another grinder', () => {
    const other = { ...event(12), id: 'other', grinderId: 'hand' };
    const { view, marks } = look([brew(8, 10), brew(14, 10)], { baseline: 'all' }, [other]);
    expect(view.events).toEqual([]);
    expect(marks.swaps).toEqual([]);
  });

  it('starts with the feeding that has more brews, and never mixes a trend', () => {
    const slow = [8, 10, 12, 14, 16, 18].map((day) => brew(day, 20 - day / 2, { slowFed: true }));
    const normal = [8, 11, 15].map((day) => brew(day, 12));
    const { view } = look([...slow, ...normal]);
    expect(view).toMatchObject({ feeding: 'slow', hasBothFeedings: true });
    expect(view.marks).toHaveLength(6);
    const both = look([...slow, ...normal], { feeding: 'both' }).view;
    expect(both.lines.map(({ slowFed }) => slowFed)).toEqual([false, true]);
    expect(look(normal, { feeding: 'slow' }).view.marks).toHaveLength(3);
  });

  it('keeps ground from frozen out until asked, and out of the trend always', () => {
    const thawed = [8, 11, 15].map((day) => brew(day, 12));
    const frozen = brew(12, 3, { groundFrozen: true });
    const off = look([...thawed, frozen]).view;
    expect(off).toMatchObject({ frozenCount: 1 });
    expect(off.marks).toHaveLength(3);
    const on = look([...thawed, frozen], { frozen: true }).view;
    expect(on.marks).toHaveLength(4);
    expect(on.lines).toEqual(off.lines);
  });

  it('turns bags off, and picks out only one that is on show', () => {
    const brews = [brew(8, 12), brew(9, 12, { bagId: 'two' }), brew(10, 12, { bagId: 'two' })];
    const { view } = look(brews, { hidden: ['one'], bagId: 'one' });
    expect(view.bags.map(({ bag, brews, isHidden }) => [bag.id, brews, isHidden])).toEqual([
      ['two', 2, false],
      ['one', 1, true],
    ]);
    expect(view.marks).toHaveLength(2);
    expect(view.bagId).toBeNull();
    expect(look(brews, { bagId: 'one' }).view.bagId).toBe('one');
  });
});

describe('in words', () => {
  const dates = { zone: 'UTC', today: '2026-11-30' };
  const falling = (changes: Partial<BrewLog> = {}) =>
    [8, 12, 16, 20, 24].map((day, index) => brew(day, 15 - index / 2, changes));

  it('says how the grind moves, which way by the grinder, and names lines only to tell them apart', () => {
    const { view, marks } = look(falling());
    const say = (of: typeof view, changes: Partial<Grinder> = {}) =>
      trendTexts(of.lines, grinder('niche', changes), marks.swaps, dates);
    expect(say(view)).toEqual(['About 0.5 finer every 4 days']);
    expect(say(view, { scaleDirection: 'higher_is_finer' })).toEqual([
      'About 0.5 coarser every 4 days',
    ]);
    const both = look([...falling(), ...falling({ slowFed: true })], { feeding: 'both' }).view;
    expect(say(both)).toEqual([
      'Normal-fed: about 0.5 finer every 4 days',
      'Slow-fed: about 0.5 finer every 4 days',
    ]);
    // A line, but not enough of one to say anything.
    const few = look(falling().slice(0, 3)).view;
    expect(few.lines).toHaveLength(1);
    expect(say(few)).toEqual([]);
  });

  it('says what is on show', () => {
    const names = { archetype: 'Espresso', grinder: 'Niche' };
    const { view, marks } = look(falling());
    expect(shownText(view, names, marks.swaps, dates)).toBe('Espresso · Niche · 5 brews');
    const swapped = look(falling(), { baseline: 'all' }, [event(14)]);
    expect(shownText(swapped.view, names, swapped.marks.swaps, dates)).toBe(
      'Espresso · Niche · All burrs · 5 brews',
    );
  });

  it('gives two bags of one roast different names', () => {
    const names = bagTexts([bag('b'), bag('a'), bag('b'), bag('c', '2025-11-01')], '2026-11-30');
    expect([...names]).toEqual([
      ['a', 'Roasted Nov 1'],
      ['b', 'Roasted Nov 1, no. 2'],
      ['c', 'Roasted Nov 1, 2025'],
    ]);
  });
});
