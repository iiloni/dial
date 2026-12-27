import type { BurrZeroEvent, Grinder } from '@dial/shared';
import { localDate } from '@dial/shared/engine/days';
import { ChevronRight, Disc3, type LucideIcon, SlidersHorizontal } from 'lucide-react';
import { useId } from 'react';
import { PressButton } from '@/components/PressButton/PressButton';
import { SlidingList } from '@/components/SlidingList/SlidingList';
import { openCellarSheet } from '@/lib/cellarSheets';
import { agoText, dateText } from '@/lib/cellarText';
import { BURR_EVENT_NAMES, offsetText } from '@/lib/gearText';
import { useBurrZeroEvents } from '@/lib/grinders';
import { useBarZone, useToday } from '@/lib/useCellar';

/**
 * A grinder's Burr & Zero Log (docs/spec.md, "Gear"): what to do about it, in words that need no
 * manual, and what was done, newest first.
 */
export function BurrLog({ grinder }: { grinder: Grinder }) {
  const id = useId();
  const { events } = useBurrZeroEvents(grinder.id);
  const zone = useBarZone();
  const today = useToday();
  return (
    <section aria-labelledby={id} className="min-w-0">
      <SlidingList of={events} className="flex flex-col gap-2">
        <h3 id={id} data-slide="title" className="px-1 font-display font-semibold text-base">
          Burr & Zero Log
        </h3>
        <div data-slide="actions" className="grid gap-2 @min-[18.7rlh]:grid-cols-2">
          <LogAction
            icon={Disc3}
            label="Swap burrs"
            hint="Other burrs are in it now."
            onPress={() => openCellarSheet({ kind: 'swapBurrs', id: grinder.id })}
          />
          <LogAction
            icon={SlidersHorizontal}
            label="Adjust zero point"
            hint="The same grind shows another number."
            onPress={() => openCellarSheet({ kind: 'adjustZero', id: grinder.id })}
          />
        </div>
        {events.length > 0 && (
          <div data-slide="log">
            <ol
              data-slide-card=""
              className="divide-y overflow-hidden rounded-2xl border bg-card text-card-foreground"
            >
              {events.map((event) => (
                <Entry key={event.id} event={event} zone={zone} today={today} />
              ))}
            </ol>
          </div>
        )}
      </SlidingList>
    </section>
  );
}

function LogAction({
  icon: Icon,
  label,
  hint,
  onPress,
}: {
  icon: LucideIcon;
  label: string;
  hint: string;
  onPress: () => void;
}) {
  return (
    <PressButton
      onClick={onPress}
      className="flex min-h-14 items-center gap-3 rounded-2xl border bg-card px-4 py-2.5"
    >
      <Icon className="size-5 shrink-0 text-brand" aria-hidden />
      <span className="flex min-w-0 flex-col">
        <span className="font-medium">{label}</span>
        <span className="text-muted-foreground text-sm">{hint}</span>
      </span>
    </PressButton>
  );
}

function Entry({ event, zone, today }: { event: BurrZeroEvent; zone: string; today: string }) {
  const { eventType, zeroOffsetDelta: delta, burrLabel, note } = event;
  const date = localDate(event.occurredAt, zone);
  const isSwap = eventType === 'swap_burrs';
  const Icon = isSwap ? Disc3 : SlidersHorizontal;
  const what = isSwap ? burrLabel : delta === null ? 'Not measured' : offsetText(delta);
  return (
    <li data-slide={event.id}>
      <PressButton
        onClick={() => openCellarSheet({ kind: 'editLogEntry', id: event.id })}
        className="flex min-h-14 w-full items-center gap-3 px-4 py-2.5 focus-visible:ring-inset"
      >
        <Icon className="size-5 shrink-0 self-start text-muted-foreground" aria-hidden />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="wrap-anywhere">
            <span className="font-medium">{BURR_EVENT_NAMES[eventType]}</span>
            {what && <span className="tabular-nums">{` · ${what}`}</span>}
          </span>
          <span className="text-muted-foreground text-sm tabular-nums">
            {`${dateText(date, today)} · ${agoText(date, today)}`}
          </span>
          {note && <span className="wrap-anywhere text-sm">{note}</span>}
        </span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </PressButton>
    </li>
  );
}
