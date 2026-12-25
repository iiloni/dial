import type { Bag, BrewLog } from '@dial/shared';
import { costPerCup } from '@dial/shared/engine/cost';
import { localDate } from '@dial/shared/engine/days';
import {
  Check,
  type LucideIcon,
  PackageOpen,
  Pencil,
  RotateCcw,
  Scale,
  Snowflake,
  Thermometer,
  Trash2,
} from 'lucide-react';
import { bagStatusText, FreshnessBadge } from '@/components/BagRow/BagRow';
import { BrewRow } from '@/components/BrewRow/BrewRow';
import type { DetailViewProps } from '@/components/DetailHost/detailViews';
import { MissingDetail } from '@/components/DetailHost/detailViews';
import { DetailRows, NotesCard } from '@/components/DetailRows/DetailRows';
import { DetailView } from '@/components/DetailView/DetailView';
import { IconButton } from '@/components/IconButton/IconButton';
import { SectionCard } from '@/components/SectionCard/SectionCard';
import { Button } from '@/components/ui/button';
import { BagWeight, WeightBar } from '@/components/WeightBar/WeightBar';
import { finishBag, openBag, reopenBag } from '@/lib/bagActions';
import type { BagFacts } from '@/lib/bagFacts';
import { useBagBrews } from '@/lib/brews';
import { openCellarSheet } from '@/lib/cellarSheets';
import {
  agoText,
  dateText,
  daysText,
  gramsText,
  instantText,
  peakDays,
  plural,
  ROAST_LEVEL_NAMES,
} from '@/lib/cellarText';
import { openDetail } from '@/lib/detailView';
import { haptics } from '@/lib/haptics';
import { dayText } from '@/lib/historyText';
import { moneyText } from '@/lib/money';
import { useShowHistory } from '@/lib/showHistory';
import { useCellar, useToday } from '@/lib/useCellar';
import { useOpenRow } from '@/lib/useOpenRow';

type Shown = { facts: BagFacts; zone: string; today: string };

/** An open bag (docs/spec.md, "Beans"): what is left, what can be done with it, and its story. */
export default function BagView({ id }: DetailViewProps) {
  const { bags, zone, isRowAwaited } = useCellar();
  const today = useToday();
  const { brews } = useBagBrews(id);
  const facts = useOpenRow(
    id,
    bags.find(({ bag }) => bag.id === id),
  );
  if (!facts) return isRowAwaited ? null : <MissingDetail kind="bag" />;
  const { bag, coffee } = facts;
  const shown = { facts, zone, today };
  const cupCents = costPerCup(bag, brews);
  const date = (value: string | null) =>
    value && `${dateText(value, today)} · ${agoText(value, today)}`;
  return (
    <DetailView
      title={coffee.name}
      subtitle={
        <button
          type="button"
          onClick={() => openDetail({ kind: 'coffee', id: coffee.id })}
          className="group -my-3 py-3 text-left text-brand underline-offset-4 outline-none hover:underline"
        >
          <span className="rounded-md group-focus-visible:ring-[3px] group-focus-visible:ring-ring/60">
            {coffee.roaster ? `${coffee.roaster} · About this coffee` : 'About this coffee'}
          </span>
        </button>
      }
      actions={
        <IconButton label="Edit bag" onClick={() => openCellarSheet({ kind: 'editBag', id })}>
          <Pencil />
        </IconButton>
      }
    >
      <section aria-label="What is left" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <BagWeight large facts={facts} />
          <FreshnessBadge facts={facts} />
        </div>
        <WeightBar large facts={facts} />
        <p className="text-muted-foreground text-sm tabular-nums">
          {`Of ${gramsText(bag.initialWeightGrams)} · ${bagStatusText(facts, shown)}`}
        </p>
      </section>
      <Actions facts={facts} />
      <Age {...shown} />
      <Portions {...shown} />
      <Brews {...shown} brews={brews} />
      <DetailRows
        title="Details"
        rows={[
          ['Roasted', date(bag.roastDate)],
          ['Bought', date(bag.purchaseDate)],
          ['Opened', date(bag.openedDate)],
          ['Finished', bag.finishedAt && instantText(bag.finishedAt, zone, today)],
          ['Price', bag.priceCents !== null && moneyText(bag.priceCents, bag.currency)],
          ['Cost per cup', cupCents !== null && moneyText(cupCents, bag.currency)],
        ]}
      />
      <NotesCard>{bag.notes}</NotesCard>
      <Delete bag={bag} hasBrews={brews.length > 0} />
    </DetailView>
  );
}

/** The brews listed before the rest is left to the History tab. */
const LATEST = 3;

/** What was last brewed from the bag, and the way to all of it. */
function Brews({ facts: { bag }, zone, today, brews }: Shown & { brews: readonly BrewLog[] }) {
  if (brews.length === 0) return null;
  return (
    <SectionCard title="Brews" flush>
      {brews.slice(0, LATEST).map((brew) => (
        <BrewRow
          key={brew.id}
          ofBag
          brew={brew}
          when={dayText(localDate(brew.brewedAt, zone), today)}
          currency={bag.currency}
        />
      ))}
      <AllBrews bagId={bag.id} count={brews.length} />
    </SectionCard>
  );
}

function AllBrews({ bagId, count }: { bagId: string; count: number }) {
  const showHistory = useShowHistory();
  return (
    <button
      type="button"
      onClick={() => {
        haptics.selection();
        showHistory({ bags: [bagId] });
      }}
      className="min-h-12 w-full px-4 text-left font-medium text-brand text-sm outline-none transition-colors hover:bg-foreground/[0.03] focus-visible:ring-[3px] focus-visible:ring-ring/60 focus-visible:ring-inset"
    >
      {count === 1 ? 'Open in History' : `All ${plural(count, 'brew')} in History`}
    </button>
  );
}

/** Deletes a bag that nothing was brewed from, or says why it stays. */
function Delete({ bag: { id, status }, hasBrews }: { bag: Bag; hasBrews: boolean }) {
  if (hasBrews)
    return (
      <p className="text-balance px-4 text-center text-muted-foreground text-sm">
        This bag has brews, so it can't be deleted.
        {status !== 'finished' && ' Finish it to put it away.'}
      </p>
    );
  return (
    <Button
      variant="ghost"
      className="self-center text-muted-foreground"
      onClick={() => openCellarSheet({ kind: 'deleteBag', id })}
    >
      <Trash2 aria-hidden />
      Delete bag
    </Button>
  );
}

/** What can be done with the bag as it is, a tap each, the likeliest first. */
function Actions({ facts }: { facts: BagFacts }) {
  const { bag, open, frozen } = facts;
  const { id, status } = bag;
  const isEmpty = bag.remainingWeightGrams === 0;
  if (status === 'finished')
    return <Action main icon={RotateCcw} label="Reopen" onPress={() => reopenBag(id)} />;
  const [first] = open;
  return (
    // As many columns as the words need, so a large system font cuts none off.
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(8.5rem,100%),1fr))] gap-2">
      {status === 'resting' && (
        <Action main icon={PackageOpen} label="Open" onPress={() => openBag(id)} />
      )}
      {first && (
        <Action
          main={status === 'frozen'}
          icon={Thermometer}
          label="Thaw"
          onPress={() => openCellarSheet({ kind: 'thaw', id: first.id })}
        />
      )}
      <Action
        icon={Scale}
        label="Adjust weight"
        onPress={() => openCellarSheet({ kind: 'adjust', id })}
      />
      {!isEmpty && (
        <Action
          icon={Snowflake}
          label="Freeze"
          onPress={() => openCellarSheet({ kind: 'freeze', id })}
        />
      )}
      <Action
        main={isEmpty && frozen === 0}
        icon={Check}
        label="Finish bag"
        onPress={() => finishBag(id)}
      />
    </div>
  );
}

function Action({
  icon: Icon,
  label,
  main = false,
  onPress,
}: {
  icon: LucideIcon;
  label: string;
  main?: boolean;
  onPress: () => void;
}) {
  return (
    <Button
      variant={main ? 'default' : 'secondary'}
      className="h-12 min-w-0 rounded-xl px-3"
      onClick={onPress}
    >
      <Icon aria-hidden />
      <span className="truncate">{label}</span>
    </Button>
  );
}

/** The age of the beans with its working, and what it means for this coffee. */
function Age({ facts: { bag, coffee, age, openedDays, lot } }: Shown) {
  const { start, end, own } = peakDays(coffee);
  if (!age)
    return (
      <SectionCard title="Age">
        <div className="flex flex-col gap-2">
          <p className="font-semibold text-lg tabular-nums">
            {openedDays === null
              ? 'Not known'
              : openedDays === 0
                ? 'Opened today'
                : `Opened ${plural(openedDays, 'day')} ago`}
          </p>
          <p className="text-muted-foreground text-sm">
            Without a roast date, this bag is left out of the drift chart.
          </p>
          <Button
            variant="link"
            className="self-start px-0"
            onClick={() => openCellarSheet({ kind: 'editBag', id: bag.id })}
          >
            Add its roast date
          </Button>
        </div>
      </SectionCard>
    );
  return (
    <SectionCard title={lot === 'counter' ? 'Age' : 'Age of the frozen beans'}>
      <div className="flex flex-col gap-1 tabular-nums">
        <p className="font-semibold text-lg">{daysText(age.effective)}</p>
        {age.frozen > 0 && (
          <p className="text-sm">
            {`${daysText(age.elapsed - age.frozen)} on the counter, ${daysText(age.frozen)} frozen. Frozen beans age about 12 times slower.`}
          </p>
        )}
        <p className="text-muted-foreground text-sm">
          {`At its peak from ${start} to ${end} days, `}
          {own
            ? 'as set for this coffee.'
            : coffee.roastLevel
              ? `as ${ROAST_LEVEL_NAMES[coffee.roastLevel].toLowerCase()} roasts are.`
              : 'as most coffees are.'}
        </p>
      </div>
    </SectionCard>
  );
}

/** What is in the freezer, each with its Thaw, and then what was. */
function Portions({ facts: { open, thawed }, zone, today }: Shown) {
  if (open.length + thawed.length === 0) return null;
  const when = (instant: string) => instantText(instant, zone, today);
  return (
    <SectionCard title="Freezer" flush>
      {[...open, ...thawed].map(({ id, weightGrams, frozenAt, thawedAt, note }) => {
        const line = [
          thawedAt ? `${when(frozenAt)} to ${when(thawedAt)}` : `Frozen since ${when(frozenAt)}`,
          note,
        ];
        return (
          <div key={id} className="flex min-h-14 items-center gap-1 pr-2">
            <button
              type="button"
              aria-label={`Edit the ${gramsText(weightGrams)} ${thawedAt ? 'thawed' : 'frozen'}`}
              onClick={() => openCellarSheet({ kind: 'editPortion', id })}
              className="flex min-h-14 min-w-0 flex-1 flex-col justify-center rounded-2xl py-2 pr-2 pl-4 text-left outline-none transition-colors hover:bg-foreground/[0.03] focus-visible:ring-[3px] focus-visible:ring-ring/60 focus-visible:ring-inset"
            >
              <span className="font-medium tabular-nums">
                {`${gramsText(weightGrams)}${thawedAt ? ' thawed' : ''}`}
              </span>
              <span className="wrap-anywhere text-muted-foreground text-sm tabular-nums">
                {line.filter(Boolean).join(' · ')}
              </span>
            </button>
            {thawedAt === null && (
              <Button
                variant="secondary"
                className="rounded-xl"
                aria-label={`Thaw the ${gramsText(weightGrams)}`}
                onClick={() => openCellarSheet({ kind: 'thaw', id })}
              >
                Thaw
              </Button>
            )}
          </div>
        );
      })}
    </SectionCard>
  );
}
