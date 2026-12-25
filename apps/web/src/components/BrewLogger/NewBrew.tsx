import type { Brewer } from '@dial/shared';
import { useNavigate } from '@tanstack/react-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { uuidv7 } from 'uuidv7';
import { BrewFrame } from '@/components/BrewFrame/BrewFrame';
import { BrewTimer } from '@/components/BrewTimer/BrewTimer';
import { SetupSteps } from '@/components/SetupSteps/SetupSteps';
import { Button } from '@/components/ui/button';
import type { BagFacts } from '@/lib/bagFacts';
import { compareBags } from '@/lib/bagFacts';
import { brewToStart } from '@/lib/barOrder';
import { answerAdvice } from '@/lib/brewAdvice';
import { isRunning, timedFields } from '@/lib/brewClock';
import {
  getBrewDraft,
  offerUnsaved,
  putBrewDraft,
  takeUnsaved,
  useBrewDraft,
  useOpenLogger,
} from '@/lib/brewDraft';
import {
  type BrewDraft,
  type BrewFormValues,
  correctBag,
  correctBrewer,
  corrected,
  groundInto,
  hasTyped,
  refilled,
  timeInto,
  typeInto,
  valuesOf,
  withGrinder,
} from '@/lib/brewForm';
import { BREW_PATH, isEmptyBrew, isSameBrew } from '@/lib/brewPath';
import type { BrewSearch } from '@/lib/brewSearch';
import { getBrewTimer, moveBrewTimer, useBrewTimer } from '@/lib/brewTimer';
import { guidedPlan, withAnswer } from '@/lib/guidedPlan';
import { filledIn, newBrewDraft, pairOf, predictFor } from '@/lib/newBrew';
import { saveNewBrew } from '@/lib/saveBrew';
import { brewLogs } from '@/lib/synced/brewLogs';
import { useBrewHistory } from '@/lib/useBrewHistory';
import { useMode } from '@/lib/userSettings';
import { BrewForm } from './BrewForm';
import { BrewHeader } from './BrewHeader';
import { finishTyping, useFinishTyping, useLeaveLogger } from './useLeaveLogger';

/**
 * The logger of a new brew. It shows the account's draft if there is one, and else what the address
 * asks for, filled in from the rows. That becomes the draft with the first thing that is set, or
 * with the timer.
 */
export function NewBrew({ search }: { search: BrewSearch }) {
  const { bags, brewers, history, events, isAwaited } = useBrewHistory();
  const bar = useMemo(() => ({ bags, brewers, history }), [bags, brewers, history]);
  const navigate = useNavigate();
  const openLogger = useOpenLogger();
  const leave = useLeaveLogger();
  useFinishTyping();
  const kept = useBrewDraft('new');
  const timer = useBrewTimer();
  // One time for as long as it is open: a predicted grind must not move with the clock.
  const [opened] = useState(() => ({ id: uuidv7(), at: Date.now() }));

  // Once there is a draft, its end is the logger's: saved or discarded, here or in another tab.
  const [hadDraft, setHadDraft] = useState(kept !== null);
  if (kept && !hadDraft) setHadDraft(true);
  const isGone = hadDraft && !kept;
  useEffect(() => {
    if (isGone) leave();
  }, [isGone, leave]);

  const fresh = useMemo(
    () => (kept || isGone || isAwaited ? null : newBrewDraft(search, bar, opened)),
    [kept, isGone, isAwaited, search, bar, opened],
  );
  const shown = kept ?? fresh;

  const setAddress = useCallback(
    (to: BrewSearch) => void navigate({ to: BREW_PATH, search: to, replace: true }),
    [navigate],
  );
  // A reload, a link or Back can lead to another address than the draft's.
  const start =
    !kept && !isGone && !isAwaited && isEmptyBrew(search)
      ? brewToStart(
          bags.map(({ bag }) => bag),
          brewers,
          history.brews,
        )
      : null;
  const address = kept?.brew ?? start;
  useEffect(() => {
    if (address && !isSameBrew(address, search)) setAddress(address);
  }, [address, search, setAddress]);

  // The timer is this brew's, whichever way they came to be apart.
  useEffect(() => {
    if (!timer || !shown) return;
    // It can have run since before the bag was picked, with nowhere to put its times.
    if (!kept) putBrewDraft('new', timeInto(shown, timedFields(timer)));
    const { archetype, brew } = shown;
    if (timer.archetype !== archetype || !isSameBrew(timer.brew, brew))
      moveBrewTimer({ archetype, brew });
  }, [timer, kept, shown]);

  // From what is stored now: another tab, or the event before this one, may have changed it.
  const latest = useRef(fresh);
  latest.current = fresh;
  const update = useCallback((change: (draft: BrewDraft) => BrewDraft) => {
    const now = getBrewDraft('new') ?? latest.current;
    if (now) putBrewDraft('new', change(now));
  }, []);

  // The Burr & Zero Log can come after a draft was made. Once the timer has run, the coffee is ground.
  const known = useRef({ bar, events });
  useEffect(() => {
    const before = known.current;
    known.current = { bar, events };
    if (before.events === events || !kept || timer) return;
    const fill = (from: typeof bar) => newBrewDraft(kept.brew, from, opened);
    update((now) => corrected(now, fill(before.bar), fill(bar)));
  }, [bar, events, kept, timer, opened, update]);

  const pair = pairOf(search, bar);
  const values = shown && valuesOf(shown);
  const facts = values ? (bags.find(({ bag }) => bag.id === values.bagId) ?? null) : pair.facts;
  const brewer = values ? (brewers.find(({ id }) => id === values.brewerId) ?? null) : pair.brewer;
  const grinder = values && (history.grinders.find(({ id }) => id === values.grinderId) ?? null);
  const predict = facts && brewer && predictFor(facts, brewer, history);

  /**
   * Another bag or brewer: filled in anew, with what the user has set. The one that stays can be
   * finished or put away by now. Without it, only the one picked changes.
   */
  function move(to: { facts?: BagFacts; brewer?: Brewer }) {
    const bag = to.facts ?? facts;
    const used = to.brewer ?? brewer;
    const brew: BrewSearch = {
      ...(bag && { bag: bag.bag.id }),
      ...(used && { brewer: used.id }),
    };
    const now = getBrewDraft('new');
    if (!now) setAddress(brew);
    else if (bag && used)
      putBrewDraft(
        'new',
        refilled(now, filledIn(bag, used, brew, history, opened), predictFor(bag, used, history)),
      );
    else if (bag) putBrewDraft('new', { ...correctBag(now, bag.bag.id), brew });
    else if (used) putBrewDraft('new', { ...correctBrewer(now, used), brew });
  }

  function type(changes: Partial<BrewFormValues>) {
    update((now) => {
      const next = typeInto(now, changes);
      const running = getBrewTimer();
      return typeof changes.brewTimeSeconds === 'number' && isRunning(running)
        ? { ...next, timedByHand: running?.run ?? null }
        : // Emptied, the field waits for the timer again.
          'brewTimeSeconds' in changes
          ? { ...next, timedByHand: null }
          : next;
    });
  }

  const isGuided = useMode() === 'guided';
  const plan = useMemo(
    () => (isGuided && shown ? guidedPlan(shown, history) : null),
    [isGuided, shown, history],
  );
  /** The last shot's advice, answered here instead of after its taste. */
  function answer(takes: boolean) {
    const pending = plan?.pending;
    if (!pending) return;
    answerAdvice(pending.id, takes ? { value: null } : null);
    const previous = brewLogs.get(pending.id);
    // Without a draft the rows alone say what is filled in.
    if (previous && getBrewDraft('new'))
      update((now) => withAnswer(now, pending, previous, history));
  }

  const canSave = facts !== null && brewer !== null && shown !== null;
  const save = useRef(() => {});
  save.current = () => {
    finishTyping();
    const draft = getBrewDraft('new') ?? latest.current;
    if (draft && saveNewBrew(draft, hadDraft, openLogger)) leave();
    else if (!draft && hadDraft) leave();
  };
  const action = useMemo(
    () => ({ label: 'Save', onPress: () => save.current(), disabled: !canSave }),
    [canSave],
  );

  function discard() {
    finishTyping();
    offerUnsaved(takeUnsaved('new'), 'Brew discarded', openLogger);
    leave();
  }

  const usable = bags.filter(({ bag }) => bag.status !== 'finished' || bag === facts?.bag);
  const machines = brewers.filter((each) => each.archivedAt === null || each === brewer);
  const steps = [
    ...(machines.length === 0 ? (['brewer'] as const) : []),
    ...(usable.length === 0 ? (['bag'] as const) : []),
  ];
  return (
    <BrewFrame
      timer={
        (brewer || timer) && (
          <BrewTimer
            archetype={shown?.archetype ?? brewer?.archetype ?? 'espresso'}
            brew={shown?.brew ?? search}
            onFill={(times) => update((now) => timeInto(now, times))}
          />
        )
      }
      action={shown ? action : null}
    >
      {isAwaited && !(facts && brewer) ? null : steps.length > 0 && !shown ? (
        <>
          <p className="text-balance text-center text-muted-foreground">
            A brew needs a bag and a brewer.
          </p>
          <SetupSteps steps={steps} />
        </>
      ) : (
        <>
          <BrewHeader
            facts={facts}
            brewer={brewer}
            grinder={shown ? grinder : undefined}
            bags={usable.sort(compareBags)}
            brewers={machines}
            grinders={history.grinders.filter(
              ({ id, archivedAt }) => archivedAt === null || id === grinder?.id,
            )}
            onBag={(picked) => move({ facts: picked })}
            onBrewer={(picked) => move({ brewer: picked })}
            onGrinder={(picked) =>
              predict &&
              update((now) =>
                withGrinder(now, picked, newBrewDraft(now.brew, bar, opened), predict),
              )
            }
          />
          {shown && (
            <BrewForm
              draft={shown}
              facts={facts}
              grinder={grinder}
              plan={plan}
              onAnswer={answer}
              onUpdate={update}
              onType={type}
              onGround={(changes) => predict && update((now) => groundInto(now, changes, predict))}
            >
              {kept && (timer !== null || hasTyped(kept)) && (
                <Button
                  type="button"
                  variant="ghost"
                  className="h-12 self-center rounded-xl px-5 text-muted-foreground"
                  onClick={discard}
                >
                  Discard
                </Button>
              )}
            </BrewForm>
          )}
        </>
      )}
    </BrewFrame>
  );
}
