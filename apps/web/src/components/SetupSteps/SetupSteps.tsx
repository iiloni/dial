import { useNavigate } from '@tanstack/react-router';
import { CupSoda, type LucideIcon, Package, Settings2 } from 'lucide-react';
import { ListRow } from '@/components/ListRow/ListRow';
import { SectionCard } from '@/components/SectionCard/SectionCard';
import { openCellarSheet } from '@/lib/cellarSheets';

export type SetupStep = 'grinder' | 'brewer' | 'bag';

const STEPS: Record<SetupStep, { icon: LucideIcon; title: string; line: string }> = {
  grinder: { icon: Settings2, title: 'Add your grinder', line: 'For its scale and settings' },
  brewer: { icon: CupSoda, title: 'Add your brewer', line: 'An espresso machine, a V60…' },
  bag: { icon: Package, title: 'Add your bag', line: "The coffee you're drinking now" },
};

/** What a bar needs before its first brew, without what it has (docs/spec.md, "First run"). */
export function SetupSteps({ steps }: { steps: readonly SetupStep[] }) {
  const navigate = useNavigate();
  return (
    <SectionCard title="To set up" flush>
      {steps.map((step) => (
        <ListRow
          key={step}
          icon={STEPS[step].icon}
          title={STEPS[step].title}
          subtitle={STEPS[step].line}
          onPress={() => {
            if (step === 'bag') openCellarSheet({ kind: 'newBag' });
            else void navigate({ to: '/cellar', search: { view: 'gear' } });
          }}
        />
      ))}
    </SectionCard>
  );
}
