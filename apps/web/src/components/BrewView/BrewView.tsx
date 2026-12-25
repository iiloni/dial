import type { BrewLog, CaffeineEntry } from '@dial/shared';
import { localDate } from '@dial/shared/engine/days';
import { fix6 } from '@dial/shared/engine/rounding';
import { Pencil, RotateCcw, Trash2 } from 'lucide-react';
import type { DetailViewProps } from '@/components/DetailHost/detailViews';
import { MissingDetail } from '@/components/DetailHost/detailViews';
import { DetailRows, NotesCard } from '@/components/DetailRows/DetailRows';
import { DetailView } from '@/components/DetailView/DetailView';
import { Rating } from '@/components/Rating/Rating';
import { TASTE_LABELS, TasteMark } from '@/components/TasteMark/TasteMark';
import { Button } from '@/components/ui/button';
import { useBag } from '@/lib/bags';
import { removeBrew } from '@/lib/brewActions';
import { useOpenBrew } from '@/lib/brewPage';
import { useBrew } from '@/lib/brews';
import {
  brewVerb,
  DRINK_STYLE_NAMES,
  durationText,
  ratioText,
  recipeText,
  settingText,
  TOTAL_TIME_NAMES,
} from '@/lib/brewText';
import { useCaffeineEntry } from '@/lib/caffeine';
import { mgText } from '@/lib/caffeineText';
import { daysText, gramsText, plural } from '@/lib/cellarText';
import { openDetail } from '@/lib/detailView';
import { haptics } from '@/lib/haptics';
import { clockText, dayText } from '@/lib/historyText';
import { moneyText } from '@/lib/money';
import { useAwaitingSync } from '@/lib/syncStatus';
import { askTaste } from '@/lib/tasteQuestion';
import { useBarZone, useToday } from '@/lib/useCellar';
import { useOpenRow } from '@/lib/useOpenRow';
import { useTemperature } from '@/lib/userSettings';
import { BrewSession } from './BrewSession';

/**
 * An open brew (docs/spec.md, "History"): everything it was logged with, by its snapshots, and the
 * shots of its session.
 */
export default function BrewView({ id }: DetailViewProps) {
  const { brew: row, isLoading } = useBrew(id);
  const isAwaited = useAwaitingSync(isLoading, 0);
  const brew = useOpenRow(id, row && row.deletedAt === null ? row : undefined);
  const zone = useBarZone();
  const today = useToday();
  if (!brew) return isAwaited ? null : <MissingDetail kind="brew" />;
  const { snapshotRoaster, brewedAt, tasteBucket, rating } = brew;
  const when = `${dayText(localDate(brewedAt, zone), today)}, ${clockText(brewedAt, zone)}`;
  return (
    <DetailView
      title={brew.snapshotCoffeeName}
      subtitle={[snapshotRoaster, when].filter(Boolean).join(' · ')}
    >
      <section aria-label="The brew" className="flex flex-col gap-2">
        <p className="text-balance font-semibold text-2xl tabular-nums leading-tight">
          {recipeText(brew)}
        </p>
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="inline-flex items-center gap-2">
            <TasteMark taste={tasteBucket} frozen={brew.groundFrozen} decorative />
            {tasteBucket ? (
              TASTE_LABELS[tasteBucket]
            ) : (
              <Button
                variant="link"
                className="h-11 px-0"
                onClick={() => {
                  haptics.toggle();
                  askTaste(id);
                }}
              >
                How did it taste?
              </Button>
            )}
          </span>
          {rating !== null && <Rating rating={rating} />}
        </p>
      </section>
      <Actions brew={brew} />
      <BrewSession key={id} brew={brew} zone={zone} today={today} />
      <Details brew={brew} />
      <NotesCard>{brew.notes}</NotesCard>
      <Button
        variant="ghost"
        className="self-center text-muted-foreground"
        onClick={() => removeBrew(id)}
      >
        <Trash2 aria-hidden />
        Delete brew
      </Button>
    </DetailView>
  );
}

function Actions({ brew: { id, archetype } }: { brew: BrewLog }) {
  const openBrew = useOpenBrew();
  const open = (search: { from: string } | { edit: string }) => {
    haptics.toggle();
    openBrew(search);
  };
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(8.5rem,100%),1fr))] gap-2">
      <Button className="h-12 min-w-0 rounded-xl px-3" onClick={() => open({ from: id })}>
        <RotateCcw aria-hidden />
        {`${brewVerb(archetype)} again`}
      </Button>
      <Button
        variant="secondary"
        className="h-12 min-w-0 rounded-xl px-3"
        onClick={() => open({ edit: id })}
      >
        <Pencil aria-hidden />
        Edit
      </Button>
    </div>
  );
}

const grams = (value: number | null) => value !== null && gramsText(value);
const time = (value: number | null) => value !== null && durationText(value);

/** Grams in the cup, or poured, for each gram of coffee, and an immersion as it is drunk. */
function ratioOf(brew: BrewLog) {
  const { archetype, doseGrams, yieldGrams, waterWeightGrams: water } = brew;
  const ratio = (poured: number | null) => (poured ? ratioText(fix6(poured / doseGrams)) : null);
  if (archetype === 'espresso') return ratio(yieldGrams);
  const own = ratio(water && water + (brew.iceWeightGrams ?? 0));
  const dilution = archetype === 'immersion' ? brew.dilutionWaterGrams : null;
  return own && water && dilution ? `${own}, ${ratio(water + dilution)} diluted` : own;
}

/** How much of the caffeine was this user's, where that is not all of it. */
function drankText(mg: number, entry: CaffeineEntry | undefined) {
  if (!entry || entry.servings === 1) return mgText(mg);
  if (entry.servings === 0) return `${mgText(mg)}, not for me`;
  if (entry.servings > 1) return `${mgText(mg)} each, and you had ${mgText(mg * entry.servings)}`;
  return `${mgText(mg)}, of which you had ${mgText(mg * entry.servings)}`;
}

function Details({ brew }: { brew: BrewLog }) {
  const { archetype, bagId } = brew;
  const { bag } = useBag(bagId);
  const { entry } = useCaffeineEntry(brew.id);
  const { format } = useTemperature();
  const style =
    brew.drinkStyle === 'custom'
      ? (brew.drinkStyleCustom ?? DRINK_STYLE_NAMES.custom)
      : DRINK_STYLE_NAMES[brew.drinkStyle];
  return (
    <>
      <DetailRows
        title="Recipe"
        rows={[
          ['Dose', gramsText(brew.doseGrams)],
          ['Grind', brew.grindSetting !== null && settingText(brew.grindSetting)],
          ['Yield', grams(brew.yieldGrams)],
          ['Water', grams(brew.waterWeightGrams)],
          ['Ice', grams(brew.iceWeightGrams)],
          ['Dilution water', grams(brew.dilutionWaterGrams)],
          ['Ratio', ratioOf(brew)],
          ['Water temperature', brew.waterTempC !== null && format(brew.waterTempC)],
          ['Pre-infusion', time(brew.preInfusionSeconds)],
          ['Steep time', time(brew.steepTimeSeconds)],
          [TOTAL_TIME_NAMES[archetype], time(brew.brewTimeSeconds)],
          ['Pressure', brew.pressureNote],
          ...(brew.extractionParams ?? []).map(({ name, value }) => [name, value] as const),
          ['Drink', brew.temperatureMode === 'iced' ? `${style}, iced` : style],
        ]}
      />
      <DetailRows
        title="Made with"
        rows={[
          ['Brewer', brew.snapshotBrewerName],
          ['Grinder', brew.snapshotGrinderName],
          ['Fed', brew.slowFed && 'Slowly'],
          ['Beans', brew.groundFrozen && 'Ground from frozen'],
          [
            'Age of the beans',
            brew.snapshotEffectiveAgeDays !== null && daysText(brew.snapshotEffectiveAgeDays),
          ],
          [
            'Bag opened',
            brew.snapshotDaysSinceOpened !== null &&
              (brew.snapshotDaysSinceOpened === 0
                ? 'That day'
                : `${plural(brew.snapshotDaysSinceOpened, 'day')} before`),
          ],
          [
            'Cost',
            brew.snapshotCostCents !== null &&
              bag &&
              moneyText(brew.snapshotCostCents, bag.currency),
          ],
          ['Caffeine', drankText(brew.snapshotEstimatedCaffeineMg, entry)],
        ]}
      />
      {bag && (
        <Button
          variant="secondary"
          className="h-12 rounded-xl"
          onClick={() => {
            haptics.toggle();
            openDetail({ kind: 'bag', id: bagId });
          }}
        >
          Open its bag
        </Button>
      )}
    </>
  );
}
