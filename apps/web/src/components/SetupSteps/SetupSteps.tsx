import { CupSoda, type LucideIcon, Package, Settings2 } from 'lucide-react';
import { ListRow } from '@/components/ListRow/ListRow';
import { SectionCard } from '@/components/SectionCard/SectionCard';
import { Button } from '@/components/ui/button';
import { openCellarSheet } from '@/lib/cellarSheets';

export type SetupStep = 'grinder' | 'brewer' | 'bag';

const STEPS: Record<
  SetupStep,
  { icon: LucideIcon; title: string; line: string; sheet: 'newGrinder' | 'newBrewer' | 'newBag' }
> = {
  grinder: {
    icon: Settings2,
    title: 'Add your grinder',
    line: 'Optional, for grind settings',
    sheet: 'newGrinder',
  },
  brewer: {
    icon: CupSoda,
    title: 'Add your brewer',
    line: 'An espresso machine, a V60…',
    sheet: 'newBrewer',
  },
  bag: {
    icon: Package,
    title: 'Add your bag',
    line: "What you're drinking now",
    sheet: 'newBag',
  },
};

/** The focus goes on to a step that stays, or to the page, rather than away with the button. */
function moveFocusFrom(button: HTMLElement) {
  const row = button.closest('[data-setup-step]');
  const next = row?.nextElementSibling ?? row?.previousElementSibling;
  const target = next?.querySelector<HTMLElement>('button') ?? document.querySelector('main');
  target?.focus({ preventScroll: true });
}

/**
 * What a bar needs before its first brew, without what it has (docs/spec.md, "First run"). With
 * `onSkip` each can be skipped too; the brew logger leaves it out, since a brew needs them.
 */
export function SetupSteps({
  steps,
  onSkip,
}: {
  steps: readonly SetupStep[];
  onSkip?: (step: SetupStep) => void;
}) {
  return (
    <SectionCard title="To set up" flush>
      {steps.map((step) => (
        // At a large font Skip goes under its step, which would have no room left for its name.
        <div key={step} data-setup-step className="flex flex-wrap items-center justify-end">
          <div className="min-w-0 flex-1 basis-[9.3rlh]">
            <ListRow
              icon={STEPS[step].icon}
              // Wrapped, not cut: "Add you…" would be all three of them at a large font.
              title={<span className="whitespace-normal">{STEPS[step].title}</span>}
              subtitle={<span className="whitespace-normal">{STEPS[step].line}</span>}
              onPress={() => openCellarSheet({ kind: STEPS[step].sheet })}
            />
          </div>
          {onSkip && (
            <Button
              variant="ghost"
              aria-label={`Skip: ${STEPS[step].title}`}
              className="mr-2 h-11 shrink-0 text-muted-foreground"
              onClick={(event) => {
                moveFocusFrom(event.currentTarget);
                onSkip(step);
              }}
            >
              Skip
            </Button>
          )}
        </div>
      ))}
    </SectionCard>
  );
}
