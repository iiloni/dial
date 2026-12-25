import { Bean, CupSoda, type LucideIcon, NotebookPen, Package, Settings2 } from 'lucide-react';
import { type ComponentType, lazy } from 'react';
import { DetailView } from '@/components/DetailView/DetailView';
import { EmptyState } from '@/components/EmptyState/EmptyState';
import type { DetailKind } from '@/lib/detailView';

export type DetailViewProps = { id: string };

/**
 * What each kind of address opens. A kind gets its view with the feature it belongs to, as
 * `lazy(() => import('@/components/BagView/BagView'))` in place of its `missing(…)`.
 */
export const DETAIL_VIEWS: Record<DetailKind, ComponentType<DetailViewProps>> = {
  bag: lazy(() => import('@/components/BagView/BagView')),
  coffee: lazy(() => import('@/components/CoffeeView/CoffeeView')),
  grinder: lazy(() => import('@/components/GrinderView/GrinderView')),
  brewer: lazy(() => import('@/components/BrewerView/BrewerView')),
  brew: lazy(() => import('@/components/BrewView/BrewView')),
};

const KINDS: Record<DetailKind, { title: string; icon: LucideIcon }> = {
  bag: { title: 'Bag', icon: Package },
  coffee: { title: 'Coffee', icon: Bean },
  grinder: { title: 'Grinder', icon: Settings2 },
  brewer: { title: 'Brewer', icon: CupSoda },
  brew: { title: 'Brew', icon: NotebookPen },
};

/**
 * An address whose bag, coffee, grinder, brewer or brew is not on this device. A view shows it in
 * its own place once the rows have loaded and its own is not among them.
 */
export function MissingDetail({ kind }: { kind: DetailKind }) {
  const { title, icon } = KINDS[kind];
  return (
    <DetailView title={title}>
      <div className="pb-8">
        <EmptyState icon={icon} title={`This ${kind} isn't here`}>
          It may have been deleted, or it hasn't reached this device yet.
        </EmptyState>
      </div>
    </DetailView>
  );
}

function missing(kind: DetailKind) {
  return function Missing() {
    return <MissingDetail kind={kind} />;
  };
}
