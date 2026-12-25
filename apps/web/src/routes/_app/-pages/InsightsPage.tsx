import { Activity, NotebookPen } from 'lucide-react';
import { Drift } from '@/components/Drift/Drift';
import { EmptyState } from '@/components/EmptyState/EmptyState';
import { Page } from '@/components/Page/Page';
import { PageTabs } from '@/components/PageTabs/PageTabs';
import { usePageView } from '@/lib/pageView';
import { useMode } from '@/lib/userSettings';

/** Caffeine, the brew history and grind drift (docs/spec.md, "Insights"). */
export default function InsightsPage() {
  const [view, setView] = usePageView('/insights');
  const hasDrift = useMode() === 'streamlined';
  return (
    <Page title="Insights" wide>
      <PageTabs
        label="Insights"
        value={view}
        onChange={setView}
        tabs={[
          {
            value: 'caffeine',
            label: 'Caffeine',
            panel: <EmptyState icon={Activity} title="Nothing yet today" />,
          },
          {
            value: 'history',
            label: 'History',
            panel: <EmptyState icon={NotebookPen} title="No brews yet" />,
          },
          ...(hasDrift ? [{ value: 'drift' as const, label: 'Drift', panel: <Drift /> }] : []),
        ]}
      />
    </Page>
  );
}
