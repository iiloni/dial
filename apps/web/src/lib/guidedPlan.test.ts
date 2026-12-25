import type { TasteBucket } from '@dial/shared';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bagOf, emptyBar, gear, setMode } from '@/test/barRows';
import { adviceFor, answerAdvice, setNextGrind, setTaste } from './brewAdvice';
import { type BrewFormValues, groundInto, typeInto, valuesOf } from './brewForm';
import { deleteBrew, logBrew, updateBrew } from './brews';
import { addBurrZeroEvent } from './grinders';
import { guidedPlan, lockedWhy, withAnswer } from './guidedPlan';
import { newBrewDraft } from './newBrew';
import { brewLogs } from './synced/brewLogs';
import { useBrewHistory } from './useBrewHistory';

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

// Whole sessions as someone pulls them, one shot a day.

const DAY = 86_400_000;
let now = Date.parse('2026-02-01T08:00:00.000Z');
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(now);
  act(() => {
    emptyBar();
    setMode('guided');
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

type Answer = 'apply' | 'not now' | number | null;
type Shot = { time?: number | null; taste?: TasteBucket | null; answer?: Answer } & Partial<
  Pick<BrewFormValues, 'doseGrams' | 'grindSetting' | 'yieldGrams'>
>;

function session() {
  const { grinderId, machine, v60 } = gear();
  const bag = bagOf('Kenya');
  const { result } = renderHook(() => useBrewHistory());
  const at = { id: '0199f2aa-0000-7000-8000-000000000001' };
  function draft() {
    const made = newBrewDraft({ bag, brewer: machine }, result.current, { ...at, at: Date.now() });
    if (!made) throw new Error('Nothing to brew');
    return made;
  }
  const planOf = (made: ReturnType<typeof draft>) => {
    const plan = guidedPlan(made, result.current.history);
    if (!plan) throw new Error('No steps');
    return plan;
  };
  /** What the logger opens with: the recipe, and what the step card says. */
  function next() {
    const made = draft();
    const { doseGrams: dose, grindSetting: grind, yieldGrams } = valuesOf(made);
    const { step, field, isDialedIn, headline, pending } = planOf(made);
    return { recipe: [dose, grind, yieldGrams], step, field, isDialedIn, headline, pending };
  }
  /** Pulls what the logger is filled in with, and returns what the advice says. */
  function pull({ time = 28, taste = null, answer = null, ...typed }: Shot) {
    now += DAY;
    vi.setSystemTime(now);
    const { brewedAt: _, ...values } = valuesOf(typeInto(draft(), typed));
    let id = '';
    act(() => {
      id = logBrew({
        ...values,
        brewTimeSeconds: time,
        brewedAt: new Date().toISOString(),
      });
    });
    if (taste) act(() => setTaste(id, taste));
    const given = brewLogs.get(id)?.guidedRecommendation;
    if (answer !== null)
      act(() =>
        answerAdvice(
          id,
          answer === 'not now' ? null : { value: answer === 'apply' ? null : answer },
        ),
      );
    return { id, action: given?.action, value: given?.value };
  }
  return { bag, grinderId, machine, v60, result, draft, planOf, next, pull };
}

/** The first shot has no grind to go by yet, and all the tests start from 4.3. */
const start = { grindSetting: 4.3 };

describe('a session', () => {
  it('goes from sour to balanced, one change at a time', () => {
    const { next, pull } = session();
    expect(next()).toMatchObject({ recipe: [18, null, 36], step: 1, field: 'doseGrams' });

    expect(pull({ ...start, time: 18, taste: 'sour', answer: 'apply' }).action).toBe('grind_finer');
    expect(next()).toMatchObject({
      recipe: [18, 4, 36],
      step: 2,
      field: 'grindSetting',
      headline: 'Grind finer: 4.0',
    });
    expect(pull({ time: 28, taste: 'sour', answer: 'apply' }).action).toBe('yield_up');
    expect(next()).toMatchObject({ recipe: [18, 4, 41], step: 3, field: 'yieldGrams' });
    pull({ time: 31, taste: 'sour', answer: 'apply' });
    expect(next()).toMatchObject({ recipe: [18, 4, 46], step: 3 });
    expect(pull({ time: 36, taste: 'bitter', answer: 'apply' }).action).toBe('grind_coarser');
    expect(next()).toMatchObject({ recipe: [18, 4.1, 46], step: 4, field: 'grindSetting' });
    expect(pull({ time: 35, taste: 'balanced' }).action).toBe('keep');
    expect(next()).toMatchObject({
      recipe: [18, 4.1, 46],
      step: 4,
      field: null,
      isDialedIn: true,
      headline: null,
      pending: null,
    });
  });

  it('goes the other way for bitter, watery and syrupy', () => {
    const { next, pull } = session();
    pull({ ...start, time: 45, taste: 'bitter', answer: 'apply' });
    expect(next()).toMatchObject({ recipe: [18, 4.6, 36], step: 2 });
    pull({ time: 30, taste: 'watery', answer: 'apply' });
    expect(next()).toMatchObject({ recipe: [18, 4.6, 31], step: 3, field: 'yieldGrams' });
    pull({ time: 26, taste: 'syrupy', answer: 'apply' });
    expect(next()).toMatchObject({
      recipe: [18, 4.7, 31],
      step: 4,
      headline: 'Grind a touch coarser: 4.7',
    });
  });

  it('keeps the recipe and the step after a shot that was both', () => {
    const { next, pull } = session();
    pull({ ...start, taste: 'sour', answer: 'apply' });
    expect(pull({ time: 31, taste: 'both_sour_bitter' }).action).toBe('puck_prep');
    expect(next()).toMatchObject({
      recipe: [18, 4.3, 41],
      step: 3,
      field: null,
      headline: 'Keep the recipe, redo the puck',
    });
  });

  it('stays where it is after a skipped taste, and dialed in too', () => {
    const { next, pull } = session();
    pull({ ...start, taste: 'sour', answer: 'apply' });
    pull({});
    expect(next()).toMatchObject({ recipe: [18, 4.3, 41], step: 3, field: 'yieldGrams' });
    pull({ time: 31, taste: 'balanced' });
    pull({ time: 31 });
    expect(next()).toMatchObject({ step: 4, isDialedIn: true, field: null });
  });

  it('keeps the recipe and the step with Not now', () => {
    const { next, pull } = session();
    pull({ ...start, time: 18, taste: 'sour', answer: 'not now' });
    expect(next()).toMatchObject({
      recipe: [18, 4.3, 36],
      step: 1,
      field: 'doseGrams',
      headline: null,
      pending: null,
    });
  });

  it('judges the next shot by the value that was chosen', () => {
    const { next, pull } = session();
    pull({ ...start, time: 18, taste: 'sour', answer: 4.2 });
    expect(next()).toMatchObject({ recipe: [18, 4.2, 36], step: 2, headline: 'Grind finer: 4.2' });
    // One step was chosen, so one step follows.
    expect(pull({ time: 20, taste: 'sour', answer: 4.4 }).value).toBe(4.1);
    expect(next()).toMatchObject({ recipe: [18, 4.4, 36], step: 2, headline: 'Next grind: 4.4' });
  });

  it('asks for what was not measured', () => {
    const { next, pull } = session();
    pull({ ...start, time: null, taste: 'sour' });
    expect(next()).toMatchObject({
      recipe: [18, 4.3, 36],
      step: 2,
      field: 'yieldGrams',
      headline: 'Time and weigh the next shot',
    });
  });

  it('opens the dose where the grinder is at its end, and nothing between two settings', () => {
    const { next, pull } = session();
    pull({ grindSetting: 0, taste: 'sour', answer: 'apply' });
    pull({ yieldGrams: 54, time: 42, taste: 'sour' });
    expect(next()).toMatchObject({ step: 4, field: 'doseGrams', recipe: [18, 0, 54] });

    act(emptyBar);
    act(() => setMode('guided'));
    const other = session();
    other.pull({ ...start, taste: 'balanced' });
    other.pull({ taste: 'sour', answer: 'apply' });
    expect(other.next()).toMatchObject({ recipe: [18, 4.2, 36], isDialedIn: false });
    expect(other.pull({ taste: 'bitter' }).action).toBe('between');
    expect(other.next()).toMatchObject({ field: null, headline: 'Stay with this grind' });
  });

  it('goes back to the coarse grind once dialed-in beans have aged', () => {
    const { next, pull } = session();
    pull({ ...start, taste: 'balanced' });
    expect(next().isDialedIn).toBe(true);
    pull({ time: 17, taste: 'sour', answer: 'apply' });
    expect(next()).toMatchObject({
      recipe: [18, 4, 36],
      step: 2,
      field: 'grindSetting',
      isDialedIn: false,
    });
  });

  it('starts from the grind again after a burr swap, and reads a moved zero', () => {
    const { next, pull, grinderId } = session();
    const log = (values: { eventType: 'swap_burrs' | 'adjust_zero'; zeroOffsetDelta?: number }) => {
      now += 1000;
      vi.setSystemTime(now);
      act(
        () =>
          void addBurrZeroEvent({ grinderId, occurredAt: new Date(now).toISOString(), ...values }),
      );
    };
    pull({ ...start, time: 18, taste: 'sour', answer: 'apply' });
    log({ eventType: 'adjust_zero', zeroOffsetDelta: 0.5 });
    expect(next()).toMatchObject({ recipe: [18, 4.5, 36], headline: 'Grind finer: 4.5' });
    pull({ taste: 'balanced' });
    log({ eventType: 'swap_burrs' });
    expect(next()).toMatchObject({
      recipe: [18, 4.5, 36],
      field: 'grindSetting',
      isDialedIn: false,
      headline: null,
    });
    // Far off with the new burrs, which the first shot shows.
    expect(pull({ time: 12, taste: 'sour', answer: 'apply' }).action).toBe('grind_finer');
    expect(next()).toMatchObject({ step: 2, field: 'grindSetting' });
  });

  it('works the advice out again for another taste, until a shot has followed it', () => {
    const { next, pull } = session();
    const { id } = pull({ ...start, taste: 'sour', answer: 'apply' });
    expect(next().recipe).toEqual([18, 4.3, 41]);
    act(() => setTaste(id, 'bitter'));
    expect(next()).toMatchObject({
      recipe: [18, 4.3, 36],
      field: null,
      headline: 'Stop at 31 g in the cup',
      pending: { id, field: 'yieldGrams', value: 31 },
    });
    act(() => answerAdvice(id, { value: null }));
    const after = pull({ time: 26, taste: 'bitter' });
    act(() => setTaste(id, 'balanced'));
    expect(brewLogs.get(id)).toMatchObject({ guidedRecommendation: { action: 'yield_down' } });
    act(() => deleteBrew(after.id));
    expect(next()).toMatchObject({ recipe: [18, 4.3, 31], step: 3 });
  });

  it('forgets an advice that was turned round when the taste changes', () => {
    const { next, pull } = session();
    const { id } = pull({ ...start, time: 18, taste: 'sour', answer: 4.5 });
    act(() => setTaste(id, 'balanced'));
    expect(next()).toMatchObject({ recipe: [18, 4.3, 36], isDialedIn: true });
  });
});

describe('switching modes in a session', () => {
  it('keeps the place, and offers the advice that Streamlined did not show', () => {
    const { next, pull, result, draft, planOf } = session();
    pull({ ...start, time: 18, taste: 'sour', answer: 'apply' });
    act(() => setMode('streamlined'));
    const { id } = pull({ taste: 'sour' });
    act(() => setMode('guided'));
    const pending = { id, field: 'yieldGrams', value: 41 } as const;
    expect(next()).toMatchObject({ recipe: [18, 4, 36], step: 3, pending });

    // The brew on the way was there before the answer.
    const kept = typeInto(draft(), { brewTimeSeconds: 27 });
    act(() => answerAdvice(id, { value: null }));
    const row = brewLogs.get(id);
    if (!row) throw new Error('Gone');
    const { history } = result.current;
    const answered = withAnswer(kept, pending, row, history);
    expect(valuesOf(answered)).toMatchObject({ yieldGrams: 41, brewTimeSeconds: 27 });
    expect(planOf(answered)).toMatchObject({ field: 'yieldGrams', pending: null, step: 3 });
    act(() => answerAdvice(id, null));
    expect(valuesOf(withAnswer(kept, pending, row, history)).guidedStep).toBe(3);
    const declined = brewLogs.get(id);
    if (declined) expect(withAnswer(kept, pending, declined, history).filled.guidedStep).toBe(2);
    expect(result.current.history.brew(id)?.guidedAccepted).toBe(false);
  });

  it('asks again where a draft was filled in from advice that has changed since', () => {
    const { pull, draft, planOf, result } = session();
    pull({ ...start, time: 18, taste: 'sour', answer: 'apply' });
    const { id } = pull({ taste: 'sour', answer: 'apply' });
    const kept = typeInto(draft(), { brewTimeSeconds: 27 });
    expect(valuesOf(kept)).toMatchObject({ grindSetting: 4, yieldGrams: 41 });
    expect(planOf(kept).pending).toBeNull();

    // Another value of the same field, taken over on another device.
    act(() => answerAdvice(id, { value: 40 }));
    expect(planOf(kept).pending).toEqual({ id, field: 'yieldGrams', value: 40 });

    // The shot ran faster after all, so the grind changes and the yield does not.
    act(() => {
      const row = brewLogs.get(id);
      if (row) updateBrew(id, adviceFor({ ...row, brewTimeSeconds: 15 }, 'sour'));
    });
    const { pending } = planOf(kept);
    expect(pending).toMatchObject({ field: 'grindSetting' });
    if (!pending) throw new Error('Nothing to answer');
    const answered = (takes: boolean) => {
      act(() => answerAdvice(id, takes ? { value: null } : null));
      const row = brewLogs.get(id);
      if (!row) throw new Error('Gone');
      return withAnswer(kept, pending, row, result.current.history);
    };
    expect(valuesOf(answered(true))).toMatchObject({
      grindSetting: pending.value,
      yieldGrams: 36,
      brewTimeSeconds: 27,
    });
    const declined = answered(false);
    expect(valuesOf(declined)).toMatchObject({ grindSetting: 4, yieldGrams: 36 });
    expect(planOf(declined).pending).toBeNull();
  });

  it('follows a grind that was set by hand', () => {
    const { next, pull } = session();
    act(() => setMode('streamlined'));
    const { id } = pull({ ...start, time: 18, taste: 'sour' });
    act(() => setNextGrind(id, 3.9));
    act(() => setMode('guided'));
    expect(next()).toMatchObject({
      recipe: [18, 3.9, 36],
      step: 2,
      field: 'grindSetting',
      headline: 'Next grind: 3.9',
      pending: null,
    });
  });
});

it('does not offer again what the user has set, or what an old brew was followed by', () => {
  const { pull, draft, planOf, bag, machine, result } = session();
  const { id } = pull({ ...start, time: 18, taste: 'sour' });
  expect(planOf(draft()).pending).toMatchObject({ value: 4 });
  expect(planOf(typeInto(draft(), { grindSetting: 4.1 })).pending).toBeNull();
  pull({ time: 28 });
  const again = newBrewDraft({ bag, brewer: machine, from: id }, result.current, {
    id,
    at: Date.now(),
  });
  expect(again && planOf(again).pending).toBeNull();
});

it('starts from the grind with another grinder, and has no steps for other brewers', () => {
  const { pull, draft, planOf, bag, v60, result } = session();
  pull({ ...start, time: 18, taste: 'sour', answer: 'apply' });
  const other = typeInto(draft(), { grinderId: '0199f2aa-0000-7000-8000-000000000009' });
  expect(planOf(other)).toMatchObject({ field: 'grindSetting', headline: null });
  const filter = newBrewDraft({ bag, brewer: v60 }, result.current, { id: bag, at: Date.now() });
  expect(filter && guidedPlan(filter, result.current.history)).toBeNull();
  expect(groundInto(draft(), {}, () => null).filled.guidedStep).toBe(2);
});

it('says why a field stays, in a sentence or two', () => {
  const plan = {
    field: 'yieldGrams' as const,
    headline: null,
    why: null,
    pending: null,
    isDialedIn: false,
  };
  for (const field of ['doseGrams', 'grindSetting', 'yieldGrams'] as const)
    for (const step of [1, 2, 3, 4] as const)
      expect(lockedWhy(field, { ...plan, step }, '36 g')).toMatch(/^[A-Z].*\.$/);
});
