import { roundTo } from '@dial/shared/engine/rounding';
import { type LucideIcon, Minus, Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { haptics } from '@/lib/haptics';
import { HOLD_MS } from '@/lib/longPress';
import { OWN_ESCAPE } from '@/lib/ownEscape';
import { cn } from '@/lib/utils';

/** How fast a held button repeats: slow enough to stop on a number, then quicker. */
const REPEAT_MS = 110;
const FAST_REPEAT_MS = 45;
const FAST_AFTER = 10;

const decimalsOf = (step: number) => String(roundTo(step, 6)).split('.')[1]?.length ?? 0;

/**
 * With the decimal mark of this device's language (docs/spec.md, "Platform"), in the digits a
 * number keyboard types.
 */
const format = (value: number, digits: number, least = digits, signed = false) =>
  value.toLocaleString(undefined, {
    signDisplay: signed ? 'exceptZero' : 'auto',
    minimumFractionDigits: least,
    maximumFractionDigits: digits,
    useGrouping: false,
    numberingSystem: 'latn',
  });

/** A number as someone types it, with a point or a comma. Null for anything else. */
function parse(text: string) {
  // Some languages write a minus sign (U+2212) where a keyboard has a hyphen.
  const value = Number(text.trim().replace(',', '.').replace('\u2212', '-'));
  return text.trim() === '' || !Number.isFinite(value) ? null : value;
}

/**
 * A number set with damp hands and no keyboard (docs/spec.md, "Fields"): a tap on − or + moves it
 * one step, holding repeats, and a tap on the number itself types it. `large`, 56 px, is for the
 * brew logger, and the rest is 44 px. Its value is null while empty, and a first tap sets `start`.
 */
export function Stepper({
  label,
  value,
  onChange,
  step,
  next = (from, direction) => from + direction * step,
  unit,
  min = 0,
  max = Number.POSITIVE_INFINITY,
  digits = decimalsOf(step),
  trim = false,
  signed = false,
  onEmpty,
  start = min,
  large = false,
  className,
}: {
  /** Names the number. Show it beside the stepper too. */
  label: string;
  value: number | null;
  onChange: (value: number) => void;
  step: number;
  /** Where a tap goes from a number, when its steps are not all the same size. */
  next?: (from: number, direction: 1 | -1) => number;
  /** After the number, such as "g". */
  unit?: string;
  min?: number;
  max?: number;
  /** Decimals shown and kept; those of the step unless a typed value may be finer. */
  digits?: number;
  /** Leaves out decimals that are zero: "250", and "180.5". */
  trim?: boolean;
  /** Writes a plus too, for a difference: "+1.5". */
  signed?: boolean;
  /** Erasing the number empties it. Without this, the last one comes back. */
  onEmpty?: () => void;
  start?: number;
  large?: boolean;
  className?: string;
}) {
  // What is being typed, until it is finished. Null while it is not being typed.
  const [draft, setDraft] = useState<string | null>(null);
  const latest = useRef(value);
  latest.current = value;
  const shown = draft ?? (value === null ? '' : format(value, digits, trim ? 0 : digits, signed));

  const isErased = onEmpty !== undefined && draft?.trim() === '';

  function set(wanted: number) {
    const kept = roundTo(Math.min(max, Math.max(min, wanted)), digits);
    if (kept === latest.current) return false;
    latest.current = kept;
    onChange(kept);
    return true;
  }

  function move(direction: 1 | -1) {
    const typed = draft === null ? null : parse(draft);
    setDraft(null);
    const from = isErased ? null : (typed ?? latest.current);
    const moved = set(from === null ? start : next(from, direction));
    if (moved) haptics.selection();
    return moved;
  }

  function finish() {
    if (draft === null) return;
    const typed = parse(draft);
    setDraft(null);
    if (isErased) onEmpty?.();
    else if (typed !== null) set(typed);
  }

  // A field that goes away while it is typed in gets no blur, as when a tap on iOS leaves the page.
  const leave = useRef(finish);
  leave.current = finish;
  useEffect(() => () => leave.current(), []);

  const button = { large, label, onStep: move };
  return (
    // biome-ignore lint/a11y/useSemanticElements: A fieldset cannot be a flex row in every browser.
    <div
      role="group"
      aria-label={label}
      // A finger that holds a button may drift.
      data-no-pull=""
      className={cn(
        'flex items-stretch rounded-2xl border bg-card',
        large ? 'h-[3.75rem]' : 'h-11',
        className,
      )}
    >
      <StepButton {...button} direction={-1} icon={Minus} spent={value !== null && value <= min} />
      {/* As tall as the stepper, so that a tap over or under the number types it too. */}
      <label className="grid min-w-0 flex-1 cursor-text auto-cols-[minmax(0,auto)] grid-flow-col place-content-center items-baseline gap-1 px-1">
        <input
          type="text"
          // The number keyboard of an iPhone has no minus.
          inputMode={signed ? 'text' : 'decimal'}
          autoComplete="off"
          enterKeyHint="done"
          role="spinbutton"
          aria-label={unit ? `${label}, ${unit}` : label}
          aria-valuenow={value ?? undefined}
          aria-valuemin={min}
          aria-valuemax={Number.isFinite(max) ? max : undefined}
          {...(draft !== null && { [OWN_ESCAPE]: '' })}
          placeholder="–"
          value={shown}
          // As wide as the number, so the unit stands right after it.
          style={{ width: `${Math.max(1, shown.length) + 0.5}ch` }}
          onChange={(event) => setDraft(event.target.value)}
          onFocus={(event) => event.target.select()}
          onBlur={finish}
          onKeyDown={(event) => {
            const direction = { ArrowUp: 1, ArrowDown: -1 }[event.key] as 1 | -1 | undefined;
            if (direction) {
              event.preventDefault();
              move(direction);
            } else if (event.key === 'Enter' && draft !== null) {
              // Finishes the number, not the form it is in.
              event.preventDefault();
              finish();
            } else if (event.key === 'Escape' && draft !== null) {
              event.stopPropagation();
              setDraft(null);
            }
          }}
          className={cn(
            'min-w-0 max-w-full rounded-md bg-transparent text-center font-semibold tabular-nums outline-none placeholder:text-muted-foreground focus-visible:ring-[3px] focus-visible:ring-ring/60',
            large ? 'text-2xl' : 'text-base',
          )}
        />
        {unit && <span className="shrink-0 text-muted-foreground text-sm">{unit}</span>}
      </label>
      <StepButton {...button} direction={1} icon={Plus} spent={value !== null && value >= max} />
    </div>
  );
}

function StepButton({
  direction,
  icon: Icon,
  label,
  large,
  spent,
  onStep,
}: {
  direction: 1 | -1;
  icon: LucideIcon;
  label: string;
  large: boolean;
  /** At its limit. It keeps the focus, so it is not `disabled`. */
  spent: boolean;
  onStep: (direction: 1 | -1) => boolean;
}) {
  const latest = useRef(onStep);
  latest.current = onStep;
  const timer = useRef(0);
  const repeated = useRef(false);
  const stop = () => window.clearTimeout(timer.current);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  function hold() {
    stop();
    repeated.current = false;
    let steps = 0;
    const repeat = () => {
      repeated.current = true;
      if (!latest.current(direction)) return;
      steps++;
      timer.current = window.setTimeout(repeat, steps > FAST_AFTER ? FAST_REPEAT_MS : REPEAT_MS);
    };
    timer.current = window.setTimeout(repeat, HOLD_MS);
  }

  return (
    <button
      type="button"
      aria-label={`${direction > 0 ? 'More' : 'Less'} ${label.toLowerCase()}`}
      aria-disabled={spent}
      onPointerDown={(event) => event.button === 0 && hold()}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(event) => event.preventDefault()}
      onClick={(event) => {
        // Letting go of a held button is not one more step. A key press has no detail.
        if (repeated.current && event.detail > 0) {
          repeated.current = false;
          return;
        }
        onStep(direction);
      }}
      className={cn(
        // Over the border too, so that the target is as tall as the stepper.
        '-my-px flex shrink-0 touch-manipulation select-none items-center justify-center rounded-[0.9375rem] text-brand outline-none transition-colors [-webkit-touch-callout:none] hover:bg-foreground/[0.04] focus-visible:ring-[3px] focus-visible:ring-ring/60 active:bg-foreground/[0.08] aria-disabled:text-muted-foreground aria-disabled:opacity-50',
        // Never more than a quarter, so the number fits at a large system font.
        large ? 'w-[min(4rem,25%)]' : 'w-[min(2.75rem,25%)]',
      )}
    >
      <Icon className={large ? 'size-7' : 'size-5'} strokeWidth={2.25} aria-hidden />
    </button>
  );
}
