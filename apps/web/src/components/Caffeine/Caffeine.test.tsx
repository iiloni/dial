import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { Profiler } from 'react';
import { uuidv7 } from 'uuidv7';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import {
  addCaffeineEntry,
  deleteCaffeineEntry,
  restoreCaffeineEntry,
  updateCaffeineEntry,
} from '@/lib/caffeine';
import { write } from '@/lib/collections';
import { connectDetailView, openedDetail } from '@/lib/detailView';
import { bars } from '@/lib/synced/bars';
import { caffeineEntries } from '@/lib/synced/caffeineEntries';
import { userSettings } from '@/lib/synced/userSettings';
import { updateUserSettings } from '@/lib/userSettings';
import { Caffeine } from './Caffeine';

const toast = vi.hoisted(() => Object.assign(vi.fn(), { dismiss: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
vi.mock('motion/react', async () => ({
  ...(await vi.importActual<typeof import('motion/react')>('motion/react')),
  useReducedMotion: () => true,
}));
vi.mock('@/lib/auth', async (original) => ({
  ...(await original<typeof import('@/lib/auth')>()),
  getSignedInUser: () => ({ id: 'ada' }),
}));
vi.mock('@/lib/syncedCollection', async () =>
  (await import('@/test/memoryCollections')).syncedCollectionMock(),
);
vi.mock('@/lib/collections', async () =>
  (await import('@/test/memoryCollections')).collectionsMock(),
);

const ZONE = 'America/New_York';
const DAY = 86_400_000;
/**
 * Rows in memory go by the clock: a later change to one wins. So each test has a day of its own,
 * after the one before it. The first is 2026-11-10.
 */
let day = Date.parse('2026-11-09T05:00:00.000Z');
/** An instant on the test's day in New York. */
const at = (time: string, daysAgo = 0) => {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);
  return new Date(day - daysAgo * DAY + (hours * 60 + minutes) * 60_000).toISOString();
};
const setClock = (instant: string) => vi.setSystemTime(new Date(instant));

let inView: ((shown: boolean) => void) | null = null;

beforeEach(() => {
  day += DAY;
  vi.useFakeTimers();
  setClock(at('15:00'));
  vi.stubGlobal('matchMedia', (media: string) => ({
    matches: false,
    media,
    addEventListener() {},
    removeEventListener() {},
  }));
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
        inView = (isIntersecting) => callback([{ isIntersecting }]);
      }
      observe() {}
      disconnect() {}
    },
  );
  Element.prototype.scrollTo = () => {};
  Element.prototype.scrollIntoView = () => {};
  localStorage.clear();
  toast.mockClear();
  act(() => {
    write(() => {
      for (const collection of [caffeineEntries, userSettings, bars])
        for (const id of [...collection.keys()]) collection.delete(id);
    });
    write(() => {
      bars.insert({
        id: uuidv7(),
        timeZone: ZONE,
        createdAt: at('00:00'),
        updatedAt: at('00:00'),
      });
    });
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const drink = (
  caffeineMg: number,
  consumedAt = new Date().toISOString(),
  values: { label?: string; servings?: number } = {},
) =>
  addCaffeineEntry({
    source: 'custom',
    label: 'Tea',
    caffeineMg,
    consumedAt: new Date(consumedAt).toISOString(),
    ...values,
  });

/** A brew's entry, as `logBrew` makes one. */
function brewed(caffeineMg: number, consumedAt: string) {
  const id = uuidv7();
  write(() =>
    caffeineEntries.insert({
      id,
      userId: 'ada',
      source: 'brew',
      brewLogId: id,
      consumedAt: consumedAt,
      label: 'Kenya',
      caffeineMg,
      servings: 1,
      deletedAt: null,
      createdAt: at('00:00'),
      updatedAt: at('00:00'),
    }),
  );
  return id;
}

const show = () =>
  render(
    <TooltipProvider>
      <Caffeine />
    </TooltipProvider>,
  );
const text = () => (document.body.textContent ?? '').replace(/\s/g, ' ');
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const curve = () => screen.queryByRole('img', { name: /^Active caffeine today/ });
const undo = () => {
  const [, { action }] = toast.mock.lastCall as [string, { action: { onClick(): void } }];
  act(() => action.onClick());
};
const said = () => toast.mock.lastCall?.[0];
const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

describe('the day', () => {
  it('starts with nothing, no curve, and the buttons to add a drink', () => {
    show();
    expect(screen.getByText('Nothing yet today')).toBeVisible();
    expect(screen.getByText('400 mg left')).toBeVisible();
    expect(curve()).toBeNull();
    expect(button(/^Add Cafe Latte/)).toBeVisible();
  });

  it('has the worked example of docs/algorithms.md', () => {
    drink(188, at('08:00'));
    drink(202, at('13:00'), { servings: 0.5 });
    show();
    expect(text()).toContain('289 mg of 400 mg today');
    expect(text()).toContain('111 mg left');
    expect(text()).toContain('148 mg active now');
    expect(text()).toContain('52 mg at 10:30 PM, over your cutoff');
    const table = screen.getByRole('table', { name: 'Active caffeine by the hour' });
    const rows = within(table)
      .getAllByRole('row')
      .map((row) => (row.textContent ?? '').replace(/\s/g, ' '));
    expect(rows).toContain('1:00 PM195 mg');
    expect(rows).toContain('Now, 3:00 PM148 mg');
    expect(rows).toContain('Bedtime, 10:30 PM52 mg');
    expect(rows.at(-1)).toBe('12:00 AM tomorrow42 mg');
  });

  it('says in words that it is over the limit', () => {
    drink(440);
    show();
    expect(text()).toContain('440 mg of 400 mg today');
    expect(screen.getByText('40 mg over')).toBeVisible();
  });

  it('does not call a fraction of a milligram "0 mg over"', () => {
    drink(1601, at('08:00'), { servings: 0.25 });
    show();
    expect(screen.getByText('Just over')).toBeVisible();
  });

  it('gives a late drink to its own day, and starts anew at midnight with what is left of it', () => {
    setClock(at('23:59'));
    drink(100, at('23:58'));
    show();
    expect(text()).toContain('100 mg of 400 mg today');
    wait(90_000);
    expect(screen.getByText('Nothing yet today')).toBeVisible();
    expect(screen.getByRole('region', { name: 'Yesterday' })).toHaveTextContent('Tea');
    expect(curve()).not.toBeNull();
    expect(text()).toContain('99 mg active now');
  });

  it('looks ahead to a bedtime after midnight', () => {
    updateUserSettings({ bedtime: '00:30' });
    drink(200);
    show();
    expect(text()).toMatch(/54 mg at 12:30 AM, over your cutoff/);
  });

  it.each([
    ['2026-03-08T12:00:00.000-04:00', '6:00 AM'],
    ['2026-11-01T12:00:00.000-05:00', '6:00 AM'],
  ])("keeps to the bar's clock on %s, when it changes", (now, time) => {
    setClock(now);
    const date = now.slice(0, 10);
    // Half an hour into the day, before the change, and at six, after it.
    const offset = now.slice(-6) === '-04:00' ? '-05:00' : '-04:00';
    drink(40, `${date}T00:30:00.000${offset}`);
    drink(60, `${date}T06:00:00.000${now.slice(-6)}`);
    drink(10, new Date(Date.parse(`${date}T00:00:00.000${offset}`) - 1).toISOString());
    show();
    expect(text()).toContain('100 mg of 400 mg today');
    expect(screen.getByRole('region', { name: 'Today' }).textContent?.replace(/\s/g, ' ')).toMatch(
      new RegExp(`${time}.*12:30 AM`),
    );
    expect(screen.getByRole('region', { name: 'Yesterday' })).toHaveTextContent('10 mg');
  });
});

describe('the clock', () => {
  it('moves the curve about once a minute, and nothing else on the page', () => {
    drink(200);
    const renders = vi.fn();
    const { container } = render(
      <TooltipProvider>
        <Profiler id="page" onRender={renders}>
          <Caffeine />
        </Profiler>
      </TooltipProvider>,
    );
    const still = [...container.querySelectorAll('section')].filter(
      (section) => !section.querySelector('svg[role=img]'),
    );
    expect(text()).toContain('200 mg active now');
    const changed = vi.fn();
    const watch = new MutationObserver(changed);
    for (const section of still)
      watch.observe(section, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
      });
    renders.mockClear();
    wait(5 * 60_000);
    expect(text()).toContain('198 mg active now');
    expect(renders.mock.calls.length).toBeLessThanOrEqual(6);
    expect(watch.takeRecords()).toEqual([]);
    expect(changed).not.toHaveBeenCalled();
  });

  it('stands still out of sight, and is right once it is back', () => {
    drink(200);
    show();
    act(() => inView?.(false));
    wait(60 * 60_000);
    expect(text()).toContain('200 mg active now');
    act(() => inView?.(true));
    expect(text()).toContain('174 mg active now');
  });
});

describe('adding', () => {
  it('takes one tap, counts at once, and can be undone', () => {
    show();
    fireEvent.click(button(/^Add Black Tea/), { detail: 1 });
    expect(text()).toContain('47 mg of 400 mg today');
    // It is not ahead of the clock the curve was drawn by.
    expect(text()).toContain('47 mg active now');
    expect(said()).toBe('Added Black Tea, 47 mg');
    expect([...caffeineEntries.values()]).toMatchObject([
      { source: 'preset', servings: 1, consumedAt: at('15:00') },
    ]);
    undo();
    expect(screen.getByText('Nothing yet today')).toBeVisible();
  });

  it('sets the servings and the time when a drink is held, and adds nothing by itself', () => {
    show();
    const latte = button(/^Add Cafe Latte/);
    fireEvent.pointerDown(latte, { button: 0 });
    wait(400);
    fireEvent.pointerUp(latte);
    fireEvent.click(latte, { detail: 1 });
    const sheet = within(screen.getByRole('dialog', { name: 'Add a drink' }));
    expect(caffeineEntries.size).toBe(0);
    expect(sheet.getByRole('button', { name: 'Cafe Latte', pressed: true })).toBeVisible();
    fireEvent.click(sheet.getByRole('button', { name: 'More servings' }));
    fireEvent.change(sheet.getByLabelText('Time'), { target: { value: '09:15' } });
    fireEvent.click(sheet.getByRole('button', { name: 'Add 252 mg' }));
    expect([...caffeineEntries.values()]).toMatchObject([
      { servings: 2, caffeineMg: 126, consumedAt: at('09:15') },
    ]);
  });

  it('is a scroll and not a hold when the finger moves', () => {
    show();
    const latte = button(/^Add Cafe Latte/);
    fireEvent.pointerDown(latte, { button: 0, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(latte, { clientX: 0, clientY: 30 });
    wait(400);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('does the same from More, and refuses a time to come', () => {
    show();
    fireEvent.click(button(/^More/));
    const sheet = within(screen.getByRole('dialog', { name: 'Add a drink' }));
    fireEvent.click(sheet.getByRole('button', { name: 'Matcha' }));
    fireEvent.change(sheet.getByLabelText('Time'), { target: { value: '15:01' } });
    expect(sheet.getByRole('alert')).toHaveTextContent('That time is still to come.');
    fireEvent.click(sheet.getByRole('button', { name: 'Add 70 mg' }));
    expect(caffeineEntries.size).toBe(0);
    fireEvent.change(sheet.getByLabelText('Time'), { target: { value: '14:59' } });
    fireEvent.click(sheet.getByRole('button', { name: 'Add 70 mg' }));
    expect([...caffeineEntries.values()]).toMatchObject([{ label: 'Matcha' }]);
  });

  it('takes a drink of its own, with a name and an amount', () => {
    show();
    fireEvent.click(button('Custom'));
    const sheet = within(screen.getByRole('dialog', { name: 'Add your own' }));
    fireEvent.click(sheet.getByRole('button', { name: 'Add' }));
    expect(sheet.getAllByRole('alert').map(({ textContent }) => textContent)).toEqual([
      'Give it a name.',
      'Say how much caffeine it has.',
    ]);
    fireEvent.change(sheet.getByLabelText('Name'), { target: { value: ' Mate ' } });
    const amount = sheet.getByRole('spinbutton', { name: 'Caffeine in one, mg' });
    fireEvent.change(amount, { target: { value: '85' } });
    fireEvent.blur(amount);
    fireEvent.click(sheet.getByRole('button', { name: 'Add 85 mg' }));
    expect([...caffeineEntries.values()]).toMatchObject([
      { source: 'custom', label: 'Mate', caffeineMg: 85, servings: 1 },
    ]);
  });

  it('adds one for a double tap', () => {
    show();
    fireEvent.click(button(/^More/));
    const add = button('Add 126 mg');
    fireEvent.click(add);
    fireEvent.click(add);
    expect(caffeineEntries.size).toBe(1);
  });

  it('takes a time it refused once it has come', () => {
    show();
    fireEvent.click(button(/^More/));
    fireEvent.change(screen.getByLabelText('Time'), { target: { value: '15:01' } });
    fireEvent.click(button('Add 126 mg'));
    expect(screen.getByRole('alert')).toBeVisible();
    wait(61_000);
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(button('Add 126 mg'));
    expect(caffeineEntries.size).toBe(1);
  });

  it('shows what is wrong each time it is refused', () => {
    const scroll = vi.spyOn(Element.prototype, 'scrollIntoView');
    show();
    fireEvent.click(button('Custom'));
    fireEvent.click(button('Add'));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Mate' } });
    fireEvent.click(button('Add'));
    expect(scroll).toHaveBeenCalledTimes(2);
  });

  it('gets a half filled in drink back with Undo', () => {
    show();
    fireEvent.click(button('Custom'));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Mate' } });
    fireEvent.click(button('Close'));
    expect(said()).toBe('Discarded the new drink');
    wait(2000);
    expect(screen.queryByRole('dialog')).toBeNull();
    undo();
    expect(screen.getByLabelText('Name')).toHaveValue('Mate');
  });

  it('offers only Custom to a user who removed every preset', () => {
    updateUserSettings({ caffeinePresets: [] });
    show();
    expect(button('Custom')).toBeVisible();
    expect(screen.queryByRole('button', { name: /^(More|Add )/ })).toBeNull();
  });
});

describe('the drinks', () => {
  const save = () => fireEvent.click(button('Save'));

  it('sets how much of a brew was drunk, and nothing else of it', () => {
    brewed(202, at('08:00'));
    show();
    fireEvent.click(button(/^Kenya/));
    const sheet = within(screen.getByRole('dialog', { name: 'Kenya' }));
    expect(sheet.queryByLabelText('Name')).toBeNull();
    expect(sheet.queryByRole('button', { name: /Delete/ })).toBeNull();
    for (let taps = 0; taps < 2; taps++)
      fireEvent.click(sheet.getByRole('button', { name: 'Less servings' }));
    expect(sheet.getByText('101 mg of the 202 mg in this brew')).toBeVisible();
    save();
    expect(text()).toContain('101 mg of 400 mg today');
    expect(text()).toContain('Half of 202 mg');
    expect(said()).toBe('Changed Kenya');
    undo();
    expect(text()).toContain('202 mg of 400 mg today');
  });

  it('leads to the brew that was drunk', () => {
    const id = brewed(202, at('08:00'));
    const open = vi.fn();
    const disconnect = connectDetailView({ show: open, back() {}, pushed: () => false });
    show();
    fireEvent.click(button(/^Kenya/));
    fireEvent.click(button('Open the brew'));
    expect(open).toHaveBeenCalledWith({ kind: 'brew', id }, { push: true });
    openedDetail.set(null);
    disconnect();
  });

  it('changes only the fields that were changed, and Undo only those back', () => {
    const precise = at('08:00').replace('00.000Z', '42.123Z');
    const id = drink(50, precise);
    show();
    fireEvent.click(button(/^Tea/));
    const amount = screen.getByRole('spinbutton', { name: 'Caffeine in one, mg' });
    fireEvent.change(amount, { target: { value: '60' } });
    fireEvent.blur(amount);
    save();
    // The time keeps its seconds.
    expect(caffeineEntries.get(id)).toMatchObject({
      caffeineMg: 60,
      consumedAt: precise,
    });
    act(() => void updateCaffeineEntry(id, { label: 'Green tea' }));
    undo();
    expect(caffeineEntries.get(id)).toMatchObject({ caffeineMg: 50, label: 'Green tea' });
  });

  it('says nothing when nothing was changed', () => {
    drink(50);
    show();
    fireEvent.click(button(/^Tea/));
    save();
    expect(toast).not.toHaveBeenCalled();
  });

  it('gets changes that were not saved back with Undo', () => {
    drink(50);
    show();
    fireEvent.click(button(/^Tea/));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Mate' } });
    fireEvent.click(button('Cancel'));
    expect(said()).toBe('Discarded the changes to Tea');
    undo();
    expect(screen.getByLabelText('Name')).toHaveValue('Mate');
    save();
    expect([...caffeineEntries.values()]).toMatchObject([{ label: 'Mate', caffeineMg: 50 }]);
  });

  it('stays closed when another device deletes the open one and brings it back', () => {
    const id = drink(50);
    show();
    fireEvent.click(button(/^Tea/));
    act(() => deleteCaffeineEntry(id));
    wait(2000);
    expect(screen.queryByRole('dialog')).toBeNull();
    act(() => restoreCaffeineEntry(id));
    expect(text()).toContain('50 mg of 400 mg today');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('deletes one, with Undo', () => {
    drink(50);
    show();
    fireEvent.click(button(/^Tea/));
    fireEvent.click(button('Delete drink'));
    expect(screen.getByText('Nothing yet today')).toBeVisible();
    expect(said()).toBe('Deleted Tea');
    undo();
    expect(text()).toContain('50 mg of 400 mg today');
  });

  it('shows a week at first, and earlier days on request', () => {
    for (let days = 0; days < 9; days++) drink(10, at('09:00', days));
    show();
    const days = () =>
      screen
        .getAllByRole('region')
        .filter((each) => within(each).queryByRole('button', { name: /^Tea/ }));
    expect(days()).toHaveLength(7);
    expect(days()[0]).toHaveAccessibleName('Today');
    fireEvent.click(button('Show earlier days'));
    expect(days()).toHaveLength(9);
    expect(screen.queryByRole('button', { name: 'Show earlier days' })).toBeNull();
  });
});
