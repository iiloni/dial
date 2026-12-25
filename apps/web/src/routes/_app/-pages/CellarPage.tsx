import { Bean, CupSoda, Settings2 } from 'lucide-react';
import { EmptyState } from '@/components/EmptyState/EmptyState';
import { Page } from '@/components/Page/Page';
import { PageTabs } from '@/components/PageTabs/PageTabs';
import { usePageView } from '@/lib/pageView';

/** The coffees and bags, and the grinders and brewers (docs/spec.md, "Beans" and "Gear"). */
export default function CellarPage() {
  const [view, setView] = usePageView('/cellar');
  return (
    <Page title="Cellar">
      <PageTabs
        label="Cellar"
        value={view}
        onChange={setView}
        tabs={[
          { value: 'beans', label: 'Beans', panel: <Beans /> },
          { value: 'gear', label: 'Gear', panel: <Gear /> },
        ]}
      />
    </Page>
  );
}

function Beans() {
  return (
    <EmptyState icon={Bean} title="No coffee yet">
      Add the bag you're drinking now.
    </EmptyState>
  );
}

function Gear() {
  return (
    <div className="grid gap-x-6 pb-4 side:grid-cols-2">
      <EmptyState icon={Settings2} title="No grinders yet" />
      <EmptyState icon={CupSoda} title="No brewers yet" />
    </div>
  );
}
