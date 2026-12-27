import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
  useSearch,
} from '@tanstack/react-router';
import {
  act,
  cleanup,
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TasteSheet } from '@/components/TasteQuestion/TasteSheet';
import { TooltipProvider } from '@/components/ui/tooltip';
import { updateBag } from '@/lib/bags';
import { getBrewDraft } from '@/lib/brewDraft';
import { updateBrewer } from '@/lib/brewers';
import { brewAction } from '@/lib/brewPage';
import { brewSearchSchema } from '@/lib/brewSearch';
import { getBrewTimer, resetBrewTimer } from '@/lib/brewTimer';
import { write } from '@/lib/collections';
import { addBurrZeroEvent, addGrinder } from '@/lib/grinders';
import { bags } from '@/lib/synced/bags';
import { brewLogs } from '@/lib/synced/brewLogs';
import { caffeineEntries } from '@/lib/synced/caffeineEntries';
import { freezeIntervals } from '@/lib/synced/freezeIntervals';
import { askTaste, closeTaste, tasteQuestion } from '@/lib/tasteQuestion';
import { updateUserSettings } from '@/lib/userSettings';
import { bagOf, emptyBar, frozenBagOf, gear, pull, setMode } from '@/test/barRows';
import { EditBrew } from './EditBrew';
import { NewBrew } from './NewBrew';

const toast = vi.hoisted(() => Object.assign(vi.fn(), { dismiss: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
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
vi.mock('@/components/PageHeader/PageHeader', () => ({
  PageHeader: ({ title }: { title: string }) => <h1>{title}</h1>,
}));

// Sheets leave at once: the clock stands still.
MotionGlobalConfig.skipAnimations = true;

// Each test an hour after the one before: collections put writes in order by the clock.
let now = Date.parse('2026-01-25T08:00:00.000Z');
beforeEach(() => {
  now += 3_600_000;
  vi.useFakeTimers({ toFake: ['Date', 'performance'] });
  vi.setSystemTime(now);
  act(() => {
    resetBrewTimer();
    tasteQuestion.set(null);
    emptyBar();
  });
  vi.clearAllMocks();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

type Search = { bag?: string; brewer?: string; from?: string; edit?: string };

/** The logger over the page it was opened from, as the app has it. */
async function open(search: Search) {
  const root = createRootRoute({
    component: () => (
      <TooltipProvider>
        <Outlet />
        <TasteSheet />
      </TooltipProvider>
    ),
  });
  const brew = createRoute({
    getParentRoute: () => root,
    path: '/brew',
    validateSearch: brewSearchSchema,
    component: function Logger() {
      const asked = brewSearchSchema.parse(useSearch({ strict: false }));
      return asked.edit ? (
        <EditBrew key={asked.edit} id={asked.edit} />
      ) : (
        <NewBrew search={asked} />
      );
    },
  });
  const bar = createRoute({ getParentRoute: () => root, path: '/', component: () => 'The Bar' });
  const query = new URLSearchParams(search).toString();
  const router = createRouter({
    routeTree: root.addChildren([bar, brew]),
    history: createMemoryHistory({ initialEntries: ['/', `/brew?${query}`] }),
  });
  await act(() => router.load());
  await act(async () => void render(<RouterProvider router={router} />));
  await act(async () => {});
  return {
    path: () => router.state.location.pathname,
    search: () => router.state.location.search as Search,
  };
}

const wait = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));
const button = (name: string | RegExp) => screen.getByRole('button', { name });
/** A tap by the test's clock, which events do not follow by themselves. */
const tap = (name: string | RegExp) =>
  act(async () => {
    const event = createEvent.click(button(name));
    Object.defineProperty(event, 'timeStamp', { value: performance.now() });
    fireEvent(button(name), event);
  });
const press = async (name: string | RegExp) => {
  await tap(name);
  // Two presses closer than this are one wet finger's.
  await wait(500);
};
/** Picks from a sheet, and waits until it has slid away. */
const pick = async (part: string, name: RegExp) => {
  await press(new RegExp(`^${part}:`));
  await press(name);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
};
const save = () => act(async () => brewAction.get()?.onPress());
const field = (name: string) =>
  within(screen.getByRole('group', { name })).getByRole<HTMLInputElement>('spinbutton');
const type = async (name: string, value: string) => {
  await act(async () => {
    fireEvent.change(field(name), { target: { value } });
    fireEvent.blur(field(name));
  });
};
/** Presses Undo on the last toast that says this. */
async function undo(said: string) {
  const call = toast.mock.calls.findLast(([text]) => text === said);
  expect(call, said).toBeDefined();
  await act(async () => call?.[1].action.onClick());
  await act(async () => {});
}
const made = () => [...brewLogs.values()].filter(({ deletedAt }) => deletedAt === null);

/** A bag of Kenya that has given two espressos, and nothing else. */
function kenya() {
  const { grinderId, machine, v60 } = gear();
  const bag = bagOf('Kenya');
  const last = pull(bag, machine, { grinderId, grindSetting: 4.3, waterTempC: 93 });
  return { grinderId, machine, v60, bag, last, espresso: { bag, brewer: machine } };
}

describe('a new brew', () => {
  it('needs only the timer and Save where nothing changed, and Undo brings all of it back', async () => {
    const { bag, espresso, last } = kenya();
    const page = await open(espresso);
    expect(field('Dose').value).toBe('18.0');
    expect(field('Yield').value).toBe('36');
    expect(screen.getByText('Last 29 s')).toBeVisible();
    // Looking at it leaves nothing behind.
    expect(getBrewDraft('new')).toBeNull();

    await press('Start');
    await wait(20_000);
    await press('First drip');
    await wait(7_000);
    await save();
    expect(page.path()).toBe('/');
    const [brew] = made().filter(({ id }) => id !== last);
    expect(brew).toMatchObject({
      previousBrewId: last,
      doseGrams: 18,
      grindSetting: 4.3,
      yieldGrams: 36,
      brewTimeSeconds: 28,
      preInfusionSeconds: 20.5,
      brewedAt: new Date().toISOString(),
    });
    expect(bags.get(bag)?.remainingWeightGrams).toBe(214);
    expect(getBrewTimer()).toBeNull();
    expect(getBrewDraft('new')).toBeNull();
    expect(screen.getByRole('dialog', { name: 'How did it taste?' })).toBeVisible();

    await undo('Brew saved');
    expect(page.path()).toBe('/brew');
    expect(made().map(({ id }) => id)).toEqual([last]);
    expect(bags.get(bag)?.remainingWeightGrams).toBe(232);
    expect(tasteQuestion.get()).toBeNull();
    expect(getBrewTimer()?.accumulatedMs).toBe(28_000);
    expect(field('Shot time').value).toBe('28');
    // Saved again, it is another brew.
    await save();
    expect(made()).toHaveLength(2);
  });

  it('is saved once by a double tap, and once from two tabs', async () => {
    const { espresso, last } = kenya();
    const page = await open(espresso);
    const { onPress } = brewAction.get() ?? {};
    await act(async () => {
      onPress?.();
      onPress?.();
    });
    expect(made()).toHaveLength(2);
    expect(page.path()).toBe('/');
    act(() => closeTaste());
    cleanup();

    const second = await open(espresso);
    await press('More dose');
    const { onPress: here } = brewAction.get() ?? {};
    // The other tab was faster: the draft is gone from the device.
    localStorage.removeItem('dial-brew-draft:ada');
    await act(async () => here?.());
    expect(made().filter(({ id }) => id !== last)).toHaveLength(1);
    expect(second.path()).toBe('/');
  });

  it('closes when another tab has saved or discarded it', async () => {
    const page = await open(kenya().espresso);
    await press('More dose');
    await act(async () => {
      localStorage.removeItem('dial-brew-draft:ada');
      window.dispatchEvent(new StorageEvent('storage'));
    });
    expect(page.path()).toBe('/');
  });

  it('comes back with everything typed, whichever brew the address names', async () => {
    const { espresso, v60 } = kenya();
    const other = bagOf('Brazil');
    await open(espresso);
    await type('Yield', '41,5');
    await press('Iced');
    await press('Latte');
    cleanup();

    const page = await open({ bag: other, brewer: v60 });
    expect(page.search()).toEqual(espresso);
    expect(field('Yield').value).toBe('41.5');
    expect(button('Iced')).toHaveAttribute('aria-pressed', 'true');
    expect(button('Latte')).toHaveAttribute('aria-pressed', 'true');
  });

  it('keeps a number that was still being typed at Save', async () => {
    const { last } = kenya();
    await open({ from: last });
    await act(async () => {
      field('Yield').focus();
      fireEvent.change(field('Yield'), { target: { value: '40' } });
    });
    await save();
    expect(made().find(({ id }) => id !== last)?.yieldGrams).toBe(40);
  });

  it('keeps one as the page goes out of sight, and as it closes', async () => {
    const { espresso } = kenya();
    await open(espresso);
    const typing = (value: string) =>
      act(async () => {
        field('Yield').focus();
        fireEvent.change(field('Yield'), { target: { value } });
      });
    await typing('40');
    await act(async () => void window.dispatchEvent(new Event('pagehide')));
    expect(getBrewDraft('new')?.typed.yieldGrams).toBe(40);
    await typing('42');
    cleanup();
    expect(getBrewDraft('new')?.typed.yieldGrams).toBe(42);
  });

  it('is filled in anew for another bag, with what was typed, and follows with its timer', async () => {
    const { espresso, machine, grinderId } = kenya();
    const brazil = bagOf('Brazil');
    pull(brazil, machine, { grinderId, grindSetting: 5.1, doseGrams: 17 });
    const page = await open(espresso);
    await press('Start');
    await type('Yield', '40');
    await pick('Bag', /^Brazil/);
    expect(page.search()).toEqual({ bag: brazil, brewer: machine });
    expect([field('Dose'), field('Grind'), field('Yield')].map(({ value }) => value)).toEqual([
      '17.0',
      '5.1',
      '40',
    ]);
    expect(getBrewTimer()?.brew).toEqual({ bag: brazil, brewer: machine });
    await wait(5000);
    await press('Pause');
    expect(Number(field('Shot time').value)).toBeGreaterThan(5);
  });

  it('keeps a time typed while the timer ran, and takes the timer’s from the next stretch', async () => {
    const { espresso, last } = kenya();
    await open(espresso);
    await press('Start');
    await wait(60_000);
    await type('Shot time', '27');
    await save();
    expect(made().find(({ id }) => id !== last)?.brewTimeSeconds).toBe(27);

    await undo('Brew saved');
    await press('Resume');
    await wait(1000);
    await save();
    const time = made().find(({ id }) => id !== last)?.brewTimeSeconds;
    expect(time).toBeGreaterThan(60);
  });

  it('takes the timer’s time where the one it had was erased', async () => {
    const { espresso, last } = kenya();
    await open(espresso);
    await press('Start');
    await wait(20_000);
    await press('Pause');
    await press('Resume');
    await type('Shot time', '');
    await wait(9000);
    await save();
    expect(made().find(({ id }) => id !== last)?.brewTimeSeconds).toBeGreaterThan(29);
  });

  it('has the times of a timer that ran before the bag was picked', async () => {
    const { bag, last } = kenya();
    bagOf('Brazil');
    act(() => updateBag(bag, { finished: true }));
    await open({ from: last });
    await press('Start');
    await wait(28_000);
    await press('Pause');
    await pick('Bag', /^Brazil/);
    expect(field('Shot time').value).toBe('28.5');
    await save();
    expect(made().find(({ id }) => id !== last)?.brewTimeSeconds).toBe(28.5);
  });

  it('moves to another bag also when its brewer was put away meanwhile', async () => {
    const { espresso, machine } = kenya();
    const brazil = bagOf('Brazil');
    const page = await open(espresso);
    await press('More dose');
    act(() => updateBrewer(machine, { archived: true }));
    await pick('Bag', /^Brazil/);
    expect(page.search()).toEqual({ bag: brazil, brewer: machine });
    expect(field('Dose').value).toBe('18.1');
  });

  it('gives each brew that was put away an Undo of its own', async () => {
    const { espresso } = kenya();
    await open(espresso);
    await press('More dose');
    await press('Discard');
    cleanup();
    await open(espresso);
    await press('Less dose');
    await undo('Brew discarded');
    expect(getBrewDraft('new')?.typed.doseGrams).toBe(18.1);
    const ids = toast.mock.calls.map(([, { id }]) => id);
    expect(new Set(ids).size).toBe(2);
    await undo('Put away the other brew');
    expect(getBrewDraft('new')?.typed.doseGrams).toBe(17.9);
  });

  // The Burr & Zero Log is not waited for, so it can come once a draft has been made.
  const adjustZero = (grinderId: string) =>
    act(async () => {
      addBurrZeroEvent({
        grinderId,
        eventType: 'adjust_zero',
        occurredAt: '2026-01-22T08:00:00.000Z',
        zeroOffsetDelta: 0.5,
      });
    });

  it('takes a late correction of its grind', async () => {
    const { espresso, grinderId } = kenya();
    await open(espresso);
    await press('More dose');
    expect(field('Grind').value).toBe('4.3');
    await adjustZero(grinderId);
    expect(field('Grind').value).toBe('4.8');
    expect(getBrewDraft('new')?.typed).toEqual({ doseGrams: 18.1 });
  });

  it('keeps a grind that was set, or that the coffee is already ground at', async () => {
    const { espresso, grinderId } = kenya();
    await open(espresso);
    await press('More grind');
    await adjustZero(grinderId);
    expect(field('Grind').value).toBe('4.4');
    await press('Discard');
    cleanup();

    await open(espresso);
    const ground = field('Grind').value;
    await press('Start');
    await adjustZero(grinderId);
    expect(field('Grind').value).toBe(ground);
  });

  describe('in Guided, when the grinder’s log comes late', () => {
    async function advised(brewTimeSeconds: number) {
      const rows = kenya();
      const { setTaste } = await import('@/lib/brewAdvice');
      const { updateBrew } = await import('@/lib/brews');
      act(() => {
        updateBrew(rows.last, { brewTimeSeconds });
        setTaste(rows.last, 'sour');
        setMode('guided');
      });
      await open(rows.espresso);
      // From here on the draft is kept, and no longer follows the rows by itself.
      await type('Shot time', '30');
      expect(getBrewDraft('new')).not.toBeNull();
      return { ...rows, setTaste };
    }
    const steps = () => screen.getByRole('region', { name: 'Dialing in' });
    const use = () => screen.queryByRole('button', { name: /^Use / });

    it('keeps the grind that was taken, as the grinder reads now', async () => {
      const { grinderId } = await advised(18);
      await press('Use 4.0');
      await adjustZero(grinderId);
      expect(field('Grind').value).toBe('4.5');
      expect(steps()).toHaveTextContent('Grind finer: 4.5');
      expect(use()).toBeNull();
    });

    it('asks on about a waiting grind, and leaves the locked one', async () => {
      const { grinderId } = await advised(18);
      await adjustZero(grinderId);
      expect(button(/^Grind 4\.8.*locked/)).toBeVisible();
      await press('Use 4.5');
      expect(field('Grind').value).toBe('4.5');
    });

    it('does not bring declined advice back', async () => {
      const { grinderId } = await advised(18);
      await press('Not now');
      await adjustZero(grinderId);
      expect(button(/^Grind 4\.8.*locked/)).toBeVisible();
      expect(use()).toBeNull();
    });

    it('keeps a locked grind that was changed anyway', async () => {
      const { grinderId } = await advised(28);
      await press('Use 41 g');
      await press(/^Grind 4\.3/);
      await press('Change anyway');
      await press('Less grind');
      await adjustZero(grinderId);
      expect(field('Grind').value).toBe('4.2');
    });

    it('keeps the yield that was taken, and puts it back once its advice is withdrawn', async () => {
      const { grinderId, last, setTaste } = await advised(28);
      await press('Use 41 g');
      await adjustZero(grinderId);
      expect(field('Yield').value).toBe('41');
      expect(steps()).toHaveTextContent('Let it run to 41 g');
      expect(button(/^Grind 4\.8.*locked/)).toBeVisible();

      act(() => setTaste(last, 'bitter'));
      await adjustZero(grinderId);
      await press('Not now');
      expect(button(/^Yield 36 g.*locked/)).toBeVisible();
    });
  });

  it('says when the dose is more than is left, and saves it', async () => {
    const { espresso, bag, last } = kenya();
    act(() => updateBag(bag, { remainingWeightGrams: 10 }));
    await open(espresso);
    expect(screen.getByText('Only 10 g left')).toBeVisible();
    await save();
    const brew = made().find(({ id }) => id !== last);
    expect(brew).toMatchObject({ doseGrams: 18, deductedGrams: 10 });
    await undo('Brew saved');
    expect(bags.get(bag)?.remainingWeightGrams).toBe(10);
  });

  it('takes the dose from the portion it names', async () => {
    const { machine } = gear();
    const jar = frozenBagOf('Jar');
    await open({ bag: jar, brewer: machine });
    expect(screen.getByRole('switch', { name: 'Ground from frozen' })).toBeChecked();
    await save();
    expect([...freezeIntervals.values()].map(({ weightGrams }) => weightGrams)).toEqual([232]);
  });

  it('works without a grinder, and with one that is picked', async () => {
    const machine = gear();
    const bag = bagOf('Kenya');
    pull(bag, machine.machine);
    await open({ bag, brewer: machine.machine });
    expect(screen.queryByRole('group', { name: 'Grind' })).toBeNull();
    const comandante = addGrinder({ name: 'C40', scaleMin: 0, scaleMax: 40, scaleStep: 0.25 });
    await pick('Grinder', /^C40/);
    expect(field('Grind').value).toBe('');
    await press('More grind');
    expect(field('Grind').value).toBe('20.00');
    await press('More grind');
    await type('Grind', '21.3');
    expect(field('Grind').value).toBe('21.25');
    await save();
    expect(made()[1]).toMatchObject({ grinderId: comandante, grindSetting: 21.25 });
  });

  it('shows a temperature in the user’s unit, and saves an untouched one as it was', async () => {
    updateUserSettings({ tempUnit: 'f' });
    const { espresso, last } = kenya();
    await open(espresso);
    expect(field('Water temperature').value).toBe('199');
    await save();
    expect(made().find(({ id }) => id !== last)?.waterTempC).toBe(93);
  });

  it('steeps a cold brew in hours', async () => {
    gear();
    const { addBrewer } = await import('@/lib/brewers');
    const jar = addBrewer({ name: 'Mizudashi', archetype: 'immersion' });
    await open({ bag: bagOf('Kenya'), brewer: jar });
    await press('Iced');
    await press('Cold Brew');
    await press('More steep time');
    expect(field('Steep time').value).toBe('16');
    await press('Less steep time');
    await save();
    expect(made()[0]).toMatchObject({ steepTimeSeconds: 54_000, drinkStyle: 'cold_brew' });
  });

  it('is discarded with its timer, and Undo opens it again', async () => {
    const page = await open(kenya().espresso);
    expect(screen.queryByRole('button', { name: 'Discard' })).toBeNull();
    await press('Start');
    await press('More dose');
    await press('Pause');
    await press('Discard');
    expect(page.path()).toBe('/');
    expect([getBrewDraft('new'), getBrewTimer()]).toEqual([null, null]);
    await undo('Brew discarded');
    expect(page.path()).toBe('/brew');
    expect(field('Dose').value).toBe('18.1');
    expect(getBrewTimer()?.pausedAt).not.toBeNull();
  });

  it('opens with the likeliest brew without an address, or says what is missing', async () => {
    const { espresso } = kenya();
    const page = await open({});
    expect(page.search()).toEqual(espresso);
    cleanup();
    act(emptyBar);
    await open({});
    expect(button(/^Add your brewer/)).toBeVisible();
    expect(button(/^Add your bag/)).toBeVisible();
    expect(brewAction.get()).toBeNull();
  });

  it('shows the essential fields in Guided, and the others behind More', async () => {
    // Motion leaves out a draw at the same moment as the last one, which would be what shows the rest.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(now);
    setMode('guided');
    await open(kenya().espresso);
    expect(screen.queryByRole('group', { name: 'Pre-infusion' })).toBeNull();
    expect(screen.queryByRole('switch', { name: 'Slow-fed' })).toBeNull();
    await press('More');
    await vi.waitFor(() => expect(field('Pre-infusion')).toBeVisible());
  });

  it('has one field of the step to change in Guided, and the others once the user asks', async () => {
    setMode('guided');
    const { espresso, last } = kenya();
    const { setTaste, answerAdvice } = await import('@/lib/brewAdvice');
    act(() => {
      setTaste(last, 'sour');
      answerAdvice(last, { value: null });
    });
    await open(espresso);
    const steps = within(screen.getByRole('region', { name: 'Dialing in' }));
    expect(steps.getByText('Let it run to 41 g in the cup')).toBeVisible();
    expect(steps.getByRole('listitem', { current: 'step' })).toHaveTextContent('3Yield');
    expect(steps.getByRole('group', { name: 'Yield' })).toBeVisible();
    for (const name of ['Dose', 'Grind']) expect(screen.queryByRole('group', { name })).toBeNull();
    expect(field('Shot time')).toBeVisible();

    await press(/^Grind 4/);
    await press('Change anyway');
    expect(button('Less grind')).toHaveFocus();
    await press('Less grind');
    expect(field('Grind').value).toBe('4.2');
    expect(screen.queryByRole('group', { name: 'Dose' })).toBeNull();
    // What was set stays open, and nothing is locked in Streamlined.
    act(() => setMode('streamlined'));
    expect(field('Dose').value).toBe('18.0');
    expect(screen.queryByRole('region', { name: 'Dialing in' })).toBeNull();
    expect(field('Grind').value).toBe('4.2');
    act(() => setMode('guided'));
    expect(field('Yield').value).toBe('41');
    expect(screen.queryByRole('group', { name: 'Dose' })).toBeNull();
    await save();
    expect(made().find(({ id }) => id !== last)).toMatchObject({
      guidedStep: 3,
      grindSetting: 4.2,
      yieldGrams: 41,
    });
  });

  it('offers advice that nobody has answered, also with the timer started', async () => {
    const { espresso, last } = kenya();
    const { setTaste } = await import('@/lib/brewAdvice');
    act(() => {
      setTaste(last, 'sour');
      setMode('guided');
    });
    await open(espresso);
    await press('Start');
    await press('Use 41 g');
    expect(field('Yield').value).toBe('41');
    expect(getBrewTimer()).not.toBeNull();
    expect(brewLogs.get(last)?.guidedAccepted).toBe(true);
    expect(screen.queryByRole('button', { name: 'Not now' })).toBeNull();
    expect(screen.getByRole('region', { name: 'Dialing in' })).toHaveFocus();
  });

  it('keeps a field under the finger that is set instead of the waiting advice', async () => {
    const { espresso, last } = kenya();
    const { setTaste } = await import('@/lib/brewAdvice');
    const { updateBrew } = await import('@/lib/brews');
    act(() => {
      updateBrew(last, { brewTimeSeconds: 18 });
      setTaste(last, 'sour');
      setMode('guided');
    });
    await open(espresso);
    expect(button('Use 4.0')).toBeVisible();
    await press(/^Grind 4\.3/);
    await press('Change anyway');
    const less = button('Less grind');
    await press('Less grind');
    expect(screen.queryByRole('button', { name: 'Use 4.0' })).toBeNull();
    expect(button('Less grind')).toBe(less);
    expect(less).toHaveFocus();
  });
});

describe('a saved brew', () => {
  it('changes only what was changed, and Undo changes it back', async () => {
    const { last, bag, espresso } = kenya();
    act(() => updateBag(bag, { finished: true }));
    const before = brewLogs.get(last);
    const page = await open({ edit: last });
    expect(screen.queryByRole('timer')).toBeNull();
    await type('Yield', '40');
    await press('4');
    await press('Less servings');
    // A brew on the way is left alone.
    expect(getBrewDraft('new')).toBeNull();
    await save();
    expect(page.path()).toBe('/');
    expect(brewLogs.get(last)).toMatchObject({ yieldGrams: 40, rating: 4, doseGrams: 18 });
    expect(caffeineEntries.get(last)?.servings).toBe(0.75);
    expect(bags.get(bag)?.remainingWeightGrams).toBe(232);
    expect(tasteQuestion.get()).toBeNull();

    await undo('Changes saved');
    expect(brewLogs.get(last)).toMatchObject({
      yieldGrams: 36,
      rating: before?.rating,
      guidedRecommendation: before?.guidedRecommendation,
    });
    expect(caffeineEntries.get(last)?.servings).toBe(1);
    expect(espresso.bag).toBe(bag);
  });

  it('gives a dose back to one bag and takes it from another', async () => {
    const { last, bag } = kenya();
    const brazil = bagOf('Brazil');
    await open({ edit: last });
    await pick('Bag', /^Brazil/);
    await save();
    expect([bag, brazil].map((id) => bags.get(id)?.remainingWeightGrams)).toEqual([250, 232]);
  });

  it('keeps its draft apart from a new brew’s, and closes without one', async () => {
    const { last, espresso } = kenya();
    await open(espresso);
    await press('More dose');
    cleanup();
    await open({ edit: last });
    await type('Dose', '20');
    cleanup();
    await open(espresso);
    expect(field('Dose').value).toBe('18.1');
    cleanup();
    const page = await open({ edit: last });
    expect(field('Dose').value).toBe('20.0');
    await press('Discard changes');
    expect(page.path()).toBe('/');
    await undo('Changes discarded');
    expect(field('Dose').value).toBe('20.0');
  });

  it('works out the advice again for a corrected shot, and counts what it took itself', async () => {
    const { last, bag } = kenya();
    const { setTaste } = await import('@/lib/brewAdvice');
    act(() => {
      setTaste(last, 'sour');
      updateBag(bag, { remainingWeightGrams: 0 });
    });
    const before = brewLogs.get(last)?.guidedRecommendation;
    await open({ edit: last });
    expect(screen.queryByText(/left$/)).toBeNull();
    await type('Shot time', '15');
    await save();
    const after = brewLogs.get(last);
    expect(after?.tasteBucket).toBe('sour');
    expect(after?.guidedRecommendation).not.toEqual(before);
  });

  it('says when there is no such brew', async () => {
    kenya();
    await open({ edit: '0199f2aa-0000-7000-8000-000000000001' });
    expect(screen.getByText('That brew is not here any more')).toBeInTheDocument();
  });
});

describe('How did it taste?', () => {
  const saved = async () => {
    const rows = kenya();
    await open(rows.espresso);
    await save();
    await wait(500);
    const brew = made().find(({ id }) => id !== rows.last);
    if (!brew) throw new Error('Not saved');
    return { ...rows, id: brew.id };
  };

  it('gives one advice in Guided, which can be moved and is filled in on the next shot', async () => {
    setMode('guided');
    const { id, espresso } = await saved();
    await press('Bitter / Harsh');
    // 36 g with no time: nothing to judge it by.
    expect(screen.getByRole('dialog', { name: 'Time and weigh the next shot' })).toBeVisible();
    expect(brewLogs.get(id)).toMatchObject({ tasteBucket: 'bitter', guidedAccepted: true });
    await press('Done');
    expect(tasteQuestion.get()).toBeNull();

    const { updateBrew } = await import('@/lib/brews');
    const { setTaste } = await import('@/lib/brewAdvice');
    act(() => {
      updateBrew(id, { brewTimeSeconds: 45 });
      setTaste(id, null);
      askTaste(id);
    });
    await press('Sour / Sharp');
    expect(screen.getByRole('dialog', { name: 'Grind coarser: 4.6' })).toBeVisible();
    // Another taste, asked for from the advice.
    await press('Change the taste');
    await press('Bitter / Harsh');
    expect(brewLogs.get(id)).toMatchObject({ tasteBucket: 'bitter', guidedAccepted: null });
    await press('Less next grind');
    expect(screen.getByRole('dialog', { name: 'Grind coarser: 4.5' })).toBeVisible();
    await press('Apply to next shot');
    expect(tasteQuestion.get()).toBeNull();
    expect(brewLogs.get(id)).toMatchObject({
      guidedAccepted: true,
      guidedRecommendation: { action: 'grind_coarser', from: 4.3, value: 4.5, steps: 2 },
    });
    cleanup();
    await open(espresso);
    expect(field('Grind').value).toBe('4.5');
    // The headline says it, so the field under it does not.
    expect(screen.getByText('Grind coarser: 4.5')).toBeVisible();
    expect(screen.queryByText('From the last shot')).toBeNull();
  });

  it('keeps the recipe with Not now, and gives no advice for other brewers', async () => {
    setMode('guided');
    const { grinderId, v60, bag, id, machine } = await saved().then((rows) => rows);
    const { updateBrew } = await import('@/lib/brews');
    act(() => void updateBrew(id, { brewTimeSeconds: 18 }));
    await press('Sour / Sharp');
    await press('Not now');
    expect(tasteQuestion.get()).toBeNull();
    expect(brewLogs.get(id)?.guidedAccepted).toBe(false);

    const filter = pull(bag, v60, { grinderId, yieldGrams: null, waterWeightGrams: 250 });
    act(() => askTaste(filter));
    await press('Watery');
    expect(tasteQuestion.get()).toBeNull();
    expect(brewLogs.get(filter)?.guidedRecommendation).toBeNull();
    expect(machine).toBeTruthy();
  });

  it('ends a balanced shot, and shows the new advice after a correction', async () => {
    setMode('guided');
    const { id } = await saved();
    await press('Balanced');
    expect(screen.getByRole('dialog', { name: "That's it. Keep this recipe" })).toBeVisible();
    await press('Done');
    const { setTaste } = await import('@/lib/brewAdvice');
    act(() => setTaste(id, 'sour'));
    cleanup();
    await open({ edit: id });
    expect(screen.queryByRole('region', { name: 'Dialing in' })).toBeNull();
    await type('Shot time', '18');
    await save();
    await wait(500);
    expect(screen.getByRole('dialog', { name: 'Grind finer: 4.0' })).toBeVisible();
    await undo('Changes saved');
    expect(tasteQuestion.get()).toBeNull();
  });

  it('starts anew for a corrected shot, and ignores a second touch on Save', async () => {
    setMode('guided');
    const { id } = await saved();
    const { updateBrew } = await import('@/lib/brews');
    act(() => void updateBrew(id, { brewTimeSeconds: 18 }));
    await press('Sour / Sharp');
    await press('More next grind');
    await press('Change the taste');
    await press('Sour / Sharp');
    await press('More next grind');
    await press('Apply to next shot');
    expect(brewLogs.get(id)?.guidedRecommendation?.value).toBe(4.1);
    cleanup();

    // The same sheet goes on over the page the logger leads back to.
    await open({ edit: id });
    await act(async () => askTaste(id));
    await press('Change the taste');
    await act(async () => closeTaste(id));
    await type('Shot time', '45');
    await save();
    await tap('Apply to next shot');
    await tap('Not now');
    await tap('Less next grind');
    expect(brewLogs.get(id)?.guidedAccepted).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Grind coarser: 4.6' })).toBeVisible();
    await wait(500);
    await press('Apply to next shot');
    expect(brewLogs.get(id)?.guidedRecommendation?.value).toBe(4.6);
  });

  it('asks nothing about a corrected shot that another has followed', async () => {
    setMode('guided');
    const { id, bag, machine, grinderId } = await saved();
    await press('Sour / Sharp');
    act(() => {
      closeTaste();
      pull(bag, machine, { grinderId, previousBrewId: id });
    });
    const { answerAdvice } = await import('@/lib/brewAdvice');
    act(() => answerAdvice(id, null));
    cleanup();
    await open({ edit: id });
    await type('Dose', '19');
    await save();
    expect(brewLogs.get(id)?.doseGrams).toBe(19);
    expect(tasteQuestion.get()).toBeNull();
  });

  it('offers the next grind in Streamlined, which takes the place of the advice', async () => {
    const { id, espresso } = await saved();
    await press('Balanced');
    const next = within(screen.getByRole('dialog')).getByRole('spinbutton', { name: 'Next grind' });
    await act(async () => {
      fireEvent.change(next, { target: { value: '4.1' } });
      fireEvent.blur(next);
    });
    await press('Done');
    await act(async () => window.dispatchEvent(new Event('beforeunload')));
    expect(brewLogs.get(id)).toMatchObject({
      tasteBucket: 'balanced',
      guidedAccepted: true,
      guidedRecommendation: { action: 'manual', value: 4.1 },
    });
    cleanup();
    await open(espresso);
    expect(field('Grind').value).toBe('4.1');
    expect(screen.getByText('From the last shot')).toBeVisible();
  });

  it('is skipped, and ignores the second touch of a wet finger on Save', async () => {
    const { espresso, last } = kenya();
    await open(espresso);
    await save();
    await tap('Skip');
    expect(tasteQuestion.get()).not.toBeNull();
    await wait(500);
    await press('Skip');
    expect(tasteQuestion.get()).toBeNull();
    expect(made().find(({ id }) => id !== last)?.tasteBucket).toBeNull();
  });
});

it('leaves the servings of another member’s brew out', async () => {
  const { last } = kenya();
  // It never reaches this device.
  act(() => void write(() => void caffeineEntries.delete(last)));
  await open({ edit: last });
  expect(screen.queryByRole('group', { name: 'Servings' })).toBeNull();
});
