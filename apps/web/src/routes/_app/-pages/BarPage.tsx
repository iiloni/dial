import { Coffee } from 'lucide-react';
import { EmptyState } from '@/components/EmptyState/EmptyState';
import { Page } from '@/components/Page/Page';

/** What is on the bar to brew now (docs/spec.md, "Bar"). */
export default function BarPage() {
  return (
    <Page title="Bar">
      <EmptyState icon={Coffee} title="Your bar is empty" />
    </Page>
  );
}
