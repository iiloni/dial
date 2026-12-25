import { defaultGrinder } from '@dial/shared';
import { Pencil } from 'lucide-react';
import { BurrLog } from '@/components/BurrLog/BurrLog';
import type { DetailViewProps } from '@/components/DetailHost/detailViews';
import { MissingDetail } from '@/components/DetailHost/detailViews';
import { DetailRows } from '@/components/DetailRows/DetailRows';
import { DetailView } from '@/components/DetailView/DetailView';
import { ArchivedCard, DefaultMark, PutAway } from '@/components/GearActions/GearActions';
import { IconButton } from '@/components/IconButton/IconButton';
import { LatestBrews } from '@/components/LatestBrews/LatestBrews';
import { ScaleEnds } from '@/components/ScaleEnds/ScaleEnds';
import { SectionCard } from '@/components/SectionCard/SectionCard';
import { useBrewsWith } from '@/lib/brews';
import { openCellarSheet } from '@/lib/cellarSheets';
import { instantText } from '@/lib/cellarText';
import { makeDefaultGrinder } from '@/lib/gearActions';
import { madeByText, settingText } from '@/lib/gearText';
import { useBurrZeroEvents, useGrinders } from '@/lib/grinders';
import { useAwaitingSync } from '@/lib/syncStatus';
import { useBarZone, useToday } from '@/lib/useCellar';
import { useOpenRow } from '@/lib/useOpenRow';
import { useMode } from '@/lib/userSettings';

const DEFAULT_WORDS = { is: 'New brews start with this grinder.', make: 'Start new brews with it' };

/** An open grinder (docs/spec.md, "Gear"): its scale, its burrs, and what was done to them. */
export default function GrinderView({ id }: DetailViewProps) {
  const { grinders, isLoading } = useGrinders();
  const isAwaited = useAwaitingSync(isLoading, 0);
  const { events } = useBurrZeroEvents(id);
  const zone = useBarZone();
  const today = useToday();
  const { brews, isAwaited: brewsAwaited } = useBrewsWith('grinderId', id);
  const isStreamlined = useMode() === 'streamlined';
  const grinder = useOpenRow(
    id,
    grinders.find((each) => each.id === id),
  );
  if (!grinder) return isAwaited ? null : <MissingDetail kind="grinder" />;
  const archived = grinder.archivedAt !== null;
  const swapped = events.find(({ eventType }) => eventType === 'swap_burrs');
  return (
    <DetailView
      title={grinder.name}
      subtitle={madeByText(grinder)}
      actions={
        <IconButton
          label="Edit grinder"
          onClick={() => openCellarSheet({ kind: 'editGrinder', id })}
        >
          <Pencil />
        </IconButton>
      }
    >
      {archived ? (
        <ArchivedCard kind="grinder" id={id} />
      ) : (
        <DefaultMark
          isDefault={defaultGrinder(grinders)?.id === id}
          hasRivals={grinders.filter(({ archivedAt }) => archivedAt === null).length > 1}
          words={DEFAULT_WORDS}
          onMake={() => makeDefaultGrinder(id)}
        />
      )}
      <SectionCard title="Scale">
        <div className="flex flex-col gap-2">
          <ScaleEnds scale={grinder} />
          <p className="text-muted-foreground text-sm tabular-nums">{`${grinder.scaleDirection === 'lower_is_finer' ? 'Lower' : 'Higher'} is finer, in steps of ${settingText(grinder.scaleStep)}.`}</p>
        </div>
      </SectionCard>
      <DetailRows
        title="Details"
        rows={[
          ['Burrs', grinder.burrNote],
          // Beside the note, which nobody has to change at a swap.
          [
            swapped ? `Since ${instantText(swapped.occurredAt, zone, today)}` : '',
            isStreamlined && swapped?.burrLabel,
          ],
          ['Feeding', isStreamlined && (grinder.defaultSlowFed ? 'Slow-fed' : 'Normal')],
        ]}
      />
      {isStreamlined && <BurrLog grinder={grinder} />}
      <LatestBrews brews={brews} filters={{ grinders: [id] }} />
      <PutAway
        kind="grinder"
        id={id}
        archived={archived}
        canDelete={!brewsAwaited && brews.length === 0}
      />
    </DetailView>
  );
}
