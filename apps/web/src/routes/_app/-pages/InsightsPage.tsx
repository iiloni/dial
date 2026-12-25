import { Activity, ChartSpline, NotebookPen } from 'lucide-react';
import { EmptyState } from '@/components/EmptyState/EmptyState';
import { Page } from '@/components/Page/Page';
import { PageTabs } from '@/components/PageTabs/PageTabs';
import { usePageView } from '@/lib/pageView';

/** Caffeine, the brew history and grind drift (docs/spec.md, "Insights"). */
export default function InsightsPage() {
  const [view, setView] = usePageView('/insights');
  return (
    <Page title="Insights">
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
          {
            value: 'drift',
            label: 'Drift',
            panel: (
              <EmptyState
                icon={ChartSpline}
                title="Log a few brews of one coffee to see its drift"
              />
            ),
          },
        ]}
      />
    </Page>
  );
}
