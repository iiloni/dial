import type { Grinder, GuidedStep } from '@dial/shared';
import { Check, ChevronDown, Lock } from 'lucide-react';
import { type ReactNode, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { settingText } from '@/lib/brewText';
import { gramsText } from '@/lib/cellarText';
import type { GuidedPlan, PendingAdvice } from '@/lib/guidedPlan';
import { haptics } from '@/lib/haptics';
import { useTouchGuard } from '@/lib/useTouchGuard';
import { cn } from '@/lib/utils';

const STEPS: readonly { step: GuidedStep; name: string }[] = [
  { step: 1, name: 'Dose' },
  { step: 2, name: 'Coarse grind' },
  { step: 3, name: 'Yield' },
  { step: 4, name: 'Fine grind' },
];

const valueText = ({ field, value }: PendingAdvice, grinder: Grinder | null) =>
  value === null
    ? null
    : field === 'grindSetting'
      ? settingText(value, grinder ?? undefined)
      : gramsText(value);

/**
 * Guided's one thing to change, over the other fields: where the user is in the four steps, what to
 * do in one sentence, and the field that it is about (docs/spec.md, "Guided espresso").
 */
export function StepCard({
  plan,
  grinder,
  onAnswer,
  children,
}: {
  plan: GuidedPlan;
  grinder: Grinder | null;
  /** Takes or declines the last shot's advice, where it still waits. */
  onAnswer: (takes: boolean) => void;
  /** The field that stands out. */
  children?: ReactNode;
}) {
  const { headline, why, pending } = plan;
  const value = pending && valueText(pending, grinder);
  // The field stands where the answer was.
  const { isGuarded, guard } = useTouchGuard();
  const box = useRef<HTMLElement>(null);
  function answer(takes: boolean) {
    guard();
    onAnswer(takes);
    // The button is gone, and a keyboard or a screen reader goes on from here.
    box.current?.focus({ preventScroll: true });
  }
  return (
    <section
      ref={box}
      tabIndex={-1}
      aria-label="Dialing in"
      // Close to the header, so that all of it stands over the dock of a short phone.
      className="-mt-3 flex flex-col gap-2 rounded-2xl border bg-card px-3 py-2.5 text-card-foreground outline-none"
    >
      <StepStrip plan={plan} />
      <div className="px-1 text-pretty leading-snug">
        {headline && <p className="font-semibold tabular-nums">{headline}</p>}
        {why && <p className={cn('text-sm', headline && 'text-muted-foreground')}>{why}</p>}
      </div>
      {pending && (
        <div className="grid grid-cols-2 gap-2">
          <Button
            type="button"
            variant="secondary"
            className="h-12 rounded-xl"
            onClick={() => {
              haptics.toggle();
              answer(false);
            }}
          >
            Not now
          </Button>
          <Button
            type="button"
            className="h-12 rounded-xl tabular-nums"
            onClick={() => {
              haptics.selection();
              answer(true);
            }}
          >
            {value === null ? 'Do that' : `Use ${value}`}
          </Button>
        </div>
      )}
      {children && (
        <div className={cn('@container/step', isGuarded && 'pointer-events-none')}>{children}</div>
      )}
    </section>
  );
}

function StepStrip({ plan: { step: current, isDialedIn } }: { plan: GuidedPlan }) {
  return (
    <div className="@container flex flex-col gap-1.5">
      {/* Two in a row where a large font leaves too little room for four. */}
      <ol
        aria-label="Steps"
        className="flex gap-1.5 @max-[17rem]:gap-1 @max-[15rem]:grid @max-[15rem]:grid-cols-2 @max-[15rem]:gap-2"
      >
        {STEPS.map(({ step, name }) => {
          const isCurrent = !isDialedIn && step === current;
          const isDone = isDialedIn || step < current;
          return (
            <li
              key={step}
              aria-current={isCurrent ? 'step' : undefined}
              // By the length of its name, so that all four fit in one line on a phone.
              className="flex min-w-0 flex-auto flex-col gap-1.5"
            >
              <span
                aria-hidden
                className={cn(
                  'h-1 rounded-full',
                  isCurrent || isDone ? 'bg-brand' : 'bg-foreground/15',
                )}
              />
              <span
                className={cn(
                  'flex items-baseline gap-1 text-xs leading-tight',
                  isCurrent ? 'font-semibold text-brand' : 'text-muted-foreground',
                  isDialedIn && 'sr-only',
                )}
              >
                {isDone ? (
                  // The bar above says it too, where the names need all the room.
                  <Check
                    className="size-3 shrink-0 self-center @max-[17rem]:hidden"
                    strokeWidth={3}
                    aria-hidden
                  />
                ) : (
                  <span className="tabular-nums">{step}</span>
                )}
                {name}
                {isDone && <span className="sr-only">, done</span>}
              </span>
            </li>
          );
        })}
      </ol>
      {isDialedIn && (
        <p className="flex items-center gap-1.5 px-1 font-semibold text-brand">
          <Check className="size-4 shrink-0" strokeWidth={3} aria-hidden />
          Dialed in
        </p>
      )}
    </div>
  );
}

/**
 * A field that stays as it is in this step: its value, quietly. A tap says why, and lets the user
 * change it for this shot anyway.
 */
export function LockedRow({
  label,
  hint,
  value,
  why,
  onUnlock,
}: {
  label: string;
  hint?: string | false;
  value: string;
  why: string;
  onUnlock: () => void;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="flex flex-col rounded-2xl bg-foreground/[0.04]">
      <button
        type="button"
        aria-label={[`${label} ${value}`, hint, 'locked for this step'].filter(Boolean).join(', ')}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => {
          haptics.selection();
          setOpen(!open);
        }}
        className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-3 py-2 text-left outline-none transition-colors hover:bg-foreground/[0.03] focus-visible:ring-[3px] focus-visible:ring-ring/60"
      >
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="leading-tight">{label}</span>
          {hint && <span className="text-sm tabular-nums leading-tight">{hint}</span>}
        </span>
        <span className="shrink-0 font-semibold tabular-nums">{value}</span>
        {open ? (
          <ChevronDown className="size-4 shrink-0 rotate-180 text-muted-foreground" aria-hidden />
        ) : (
          <Lock className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        )}
      </button>
      {open && (
        <div id={id} className="flex flex-col gap-2.5 px-3 pb-3">
          <p className="text-pretty text-sm leading-snug">{why}</p>
          <Button
            type="button"
            variant="secondary"
            className="h-12 self-start rounded-xl px-5"
            onClick={() => {
              haptics.selection();
              onUnlock();
            }}
          >
            Change anyway
          </Button>
        </div>
      )}
    </div>
  );
}
