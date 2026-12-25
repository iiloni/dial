import type { Archetype } from '@dial/shared';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { TimerDigits } from '@/components/TimerDigits/TimerDigits';
import {
  clockText,
  elapsedMs,
  forgottenAfterMs,
  isForgotten,
  isRunning,
  SPLIT_LABELS,
  spokenTime,
  type TimedFields,
  type BrewTimer as Timer,
  timedFields,
  wasPaused,
} from '@/lib/brewClock';
import type { BrewSearch } from '@/lib/brewSearch';
import {
  pauseBrewTimer,
  pressAge,
  resetBrewTimer,
  restoreBrewTimer,
  restoreSplit,
  resumeBrewTimer,
  splitBrewTimer,
  startBrewTimer,
  useBrewTimer,
} from '@/lib/brewTimer';
import { feel } from '@/lib/feedback';
import { haptics } from '@/lib/haptics';
import { useInstantPress } from '@/lib/instantPress';
import { cn } from '@/lib/utils';

/** One toast for the timer, and long enough for wet hands to reach its Undo. */
const TOAST = { id: 'brew-timer', duration: 8000 };

const TOTAL_LABELS: Record<Archetype, string> = {
  espresso: 'Shot time',
  pour_over: 'Brew time',
  immersion: 'Total time',
  stovetop: 'Brew time',
  custom: 'Brew time',
};

/** Each press fills in only what it settled: the rest may have been corrected by hand since. */
const wholeTime = ({ brewTimeSeconds }: TimedFields): TimedFields =>
  brewTimeSeconds === undefined ? {} : { brewTimeSeconds };
const splitTime = ({ brewTimeSeconds: _, ...split }: TimedFields): TimedFields => split;

/**
 * The brew timer, for `BrewFrame`'s `timer` (docs/spec.md, "Brew timer"). It shows the account's
 * one timer, whichever brew that belongs to, and starts one for `archetype` and `brew`.
 *
 * `onFill` gets the fields that a press settles, in seconds: the split as it is marked, the whole
 * time at a pause. Reset gives null for each the timer had filled in, and Undo gives them back,
 * maybe after this has left the screen.
 */
export function BrewTimer({
  archetype,
  brew,
  onFill,
}: {
  archetype: Archetype;
  brew: BrewSearch;
  onFill?: (fields: TimedFields) => void;
}) {
  const timer = useBrewTimer();
  const forgotten = useForgotten(timer);
  const instant = useInstantPress();
  // Said by a screen reader. The digits are not: they would be read out all the time.
  const [said, setSaid] = useState('');
  const fill = useRef(onFill);
  fill.current = onFill;

  const running = isRunning(timer);
  const kind = timer?.archetype ?? archetype;
  const splitLabel = SPLIT_LABELS[kind];
  const totalLabel = TOTAL_LABELS[kind];

  function start(age: number) {
    if (!startBrewTimer(archetype, brew, age)) return;
    // Its Undo would bring back the timer that this one has replaced.
    toast.dismiss(TOAST.id);
    feel('start');
    setSaid('Timer started');
  }

  function resume(age: number) {
    if (!resumeBrewTimer(age)) return;
    feel('start');
    setSaid('Timer resumed');
  }

  function pause(age: number) {
    const paused = pauseBrewTimer(age);
    if (!paused) return;
    feel('pause');
    fill.current?.(wholeTime(timedFields(paused)));
    setSaid(`Paused at ${spokenTime(paused.accumulatedMs)}`);
  }

  function split(age: number) {
    const before = timer;
    const marked = splitBrewTimer(age);
    if (!marked || marked.splitMs === null || !before) return;
    feel('split');
    fill.current?.(splitTime(timedFields(marked)));
    setSaid(`${splitLabel} at ${spokenTime(marked.splitMs)}`);
    if (before.splitMs === null) return;
    toast(`${splitLabel} moved to ${clockText(marked.splitMs)}`, {
      ...TOAST,
      action: {
        label: 'Undo',
        onClick: () => {
          const restored = restoreSplit(before);
          if (restored) fill.current?.(splitTime(timedFields(restored)));
        },
      },
    });
  }

  function reset() {
    const gone = resetBrewTimer();
    if (!gone) return;
    haptics.toggle();
    setSaid('Timer reset');
    const filled = timedFields(gone);
    const fields = Object.keys({ ...filled, ...(wasPaused(gone) && { brewTimeSeconds: null }) });
    fill.current?.(Object.fromEntries(fields.map((field) => [field, null])));
    toast('Timer reset', {
      ...TOAST,
      action: {
        label: 'Undo',
        onClick: () => {
          if (!restoreBrewTimer(gone)) return;
          fill.current?.(filled);
          setSaid('Timer restored');
        },
      },
    });
  }

  const marked = timer?.splitMs ?? null;
  const note = forgotten
    ? 'Still running. Was it forgotten?'
    : marked !== null && splitLabel
      ? `${splitLabel} ${clockText(marked)}`
      : timer && !running
        ? 'Paused'
        : totalLabel;

  return (
    <section
      aria-label="Brew timer"
      className="@container flex flex-col items-center gap-3 short:gap-2"
    >
      <div className="flex w-full flex-col items-center">
        <div
          role="timer"
          aria-label={totalLabel}
          // A size of its own, so a new digit lays out nothing around it.
          className="h-[1.1em] w-full text-center font-semibold text-[length:min(5.5rem,25cqw)] tabular-nums leading-[1.1] tracking-tight [contain:size_layout_style] short:text-[length:min(4.5rem,25cqw)]"
        >
          <TimerDigits timer={timer} className="data-hours:text-[0.8em]" />
        </div>
        <p className="min-h-6 text-center text-muted-foreground tabular-nums">{note}</p>
      </div>
      <div className="flex w-full gap-3">
        {forgotten || (timer && !running) ? (
          <TimerButton key="reset" {...instant.later(reset)}>
            {forgotten ? 'Discard' : 'Reset'}
          </TimerButton>
        ) : (
          running &&
          splitLabel && (
            <TimerButton key="split" {...instant.now((event) => split(pressAge(event)))}>
              {splitLabel}
            </TimerButton>
          )
        )}
        <TimerButton
          main
          {...instant.now((event) => {
            const age = pressAge(event);
            if (!timer) start(age);
            else if (running) pause(age);
            else resume(age);
          })}
        >
          {!timer ? 'Start' : running ? 'Pause' : 'Resume'}
        </TimerButton>
      </div>
      <span role="status" className="sr-only">
        {said}
      </span>
    </section>
  );
}

function TimerButton({
  main = false,
  children,
  ...handlers
}: React.ComponentProps<'button'> & { main?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      className={cn(
        'h-[4.5rem] min-w-0 flex-1 touch-none select-none rounded-3xl px-2 font-semibold text-lg outline-none transition-colors [-webkit-touch-callout:none] focus-visible:ring-[3px] focus-visible:ring-ring/60 focus-visible:ring-offset-2 focus-visible:ring-offset-background short:h-16',
        main
          ? 'bg-brand text-brand-foreground active:bg-brand/85'
          : 'border bg-card active:bg-accent',
      )}
      {...handlers}
    >
      {children}
    </button>
  );
}

/** Whether the timer has run past its limit, also when that happens on screen. */
function useForgotten(timer: Timer | null) {
  const [forgotten, setForgotten] = useState(() => !!timer && isForgotten(timer, Date.now()));
  useEffect(() => {
    let next = 0;
    const look = () => {
      window.clearTimeout(next);
      const now = Date.now();
      const past = !!timer && isForgotten(timer, now);
      setForgotten(past);
      if (timer && isRunning(timer) && !past)
        next = window.setTimeout(
          look,
          forgottenAfterMs(timer.archetype) - elapsedMs(timer, now) + 1000,
        );
    };
    look();
    // A timeout stands still while the device sleeps.
    document.addEventListener('visibilitychange', look);
    return () => {
      window.clearTimeout(next);
      document.removeEventListener('visibilitychange', look);
    };
  }, [timer]);
  return forgotten;
}
