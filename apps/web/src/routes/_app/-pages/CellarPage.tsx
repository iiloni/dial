import { Beans } from '@/components/Beans/Beans';
import { Gear } from '@/components/Gear/Gear';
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
