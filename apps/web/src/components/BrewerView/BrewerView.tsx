import { defaultBrewer } from '@dial/shared';
import { Pencil } from 'lucide-react';
import type { DetailViewProps } from '@/components/DetailHost/detailViews';
import { MissingDetail } from '@/components/DetailHost/detailViews';
import { DetailRows } from '@/components/DetailRows/DetailRows';
import { DetailView } from '@/components/DetailView/DetailView';
import { ArchivedCard, DefaultMark, PutAway } from '@/components/GearActions/GearActions';
import { IconButton } from '@/components/IconButton/IconButton';
import { LatestBrews } from '@/components/LatestBrews/LatestBrews';
import { useBrewers } from '@/lib/brewers';
import { useBrewsWith } from '@/lib/brews';
import { openCellarSheet } from '@/lib/cellarSheets';
import { gramsText } from '@/lib/cellarText';
import { makeDefaultBrewer } from '@/lib/gearActions';
import { ARCHETYPE_NAMES, extractionText, ratioText } from '@/lib/gearText';
import { useAwaitingSync } from '@/lib/syncStatus';
import { useOpenRow } from '@/lib/useOpenRow';
import { useTemperature } from '@/lib/userSettings';

/** An open brewer (docs/spec.md, "Gear"): what it is, and what its first recipe starts with. */
export default function BrewerView({ id }: DetailViewProps) {
  const { brewers, isLoading } = useBrewers();
  const isAwaited = useAwaitingSync(isLoading, 0);
  const { brews, isAwaited: brewsAwaited } = useBrewsWith('brewerId', id);
  const temperature = useTemperature();
  const brewer = useOpenRow(
    id,
    brewers.find((each) => each.id === id),
  );
  if (!brewer) return isAwaited ? null : <MissingDetail kind="brewer" />;
  const { archetype, defaultBasketGrams, defaultWaterTempC, defaultTargetRatio } = brewer;
  const archived = brewer.archivedAt !== null;
  const kind = ARCHETYPE_NAMES[archetype];
  return (
    <DetailView
      title={brewer.name}
      subtitle={kind}
      actions={
        <IconButton label="Edit brewer" onClick={() => openCellarSheet({ kind: 'editBrewer', id })}>
          <Pencil />
        </IconButton>
      }
    >
      {archived ? (
        <ArchivedCard kind="brewer" id={id} />
      ) : (
        <DefaultMark
          isDefault={defaultBrewer(brewers, archetype)?.id === id}
          hasRivals={
            brewers.filter((each) => each.archetype === archetype && each.archivedAt === null)
              .length > 1
          }
          words={{
            is: `The first choice for ${kind}.`,
            make: `Make it the first choice for ${kind}`,
          }}
          onMake={() => makeDefaultBrewer(id)}
        />
      )}
      <DetailRows
        title="A first brew starts with"
        rows={[
          ['Basket', defaultBasketGrams !== null && gramsText(defaultBasketGrams)],
          ['Ratio', defaultTargetRatio !== null && ratioText(defaultTargetRatio)],
          ['Water', defaultWaterTempC !== null && temperature.format(defaultWaterTempC)],
        ]}
      />
      <DetailRows title="Caffeine" rows={[['It gets out of the beans', extractionText(brewer)]]} />
      <LatestBrews brews={brews} filters={{ brewers: [id] }} />
      <PutAway
        kind="brewer"
        id={id}
        archived={archived}
        canDelete={!brewsAwaited && brews.length === 0}
      />
    </DetailView>
  );
}
