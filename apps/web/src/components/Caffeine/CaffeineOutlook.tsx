import type { CaffeineEntry } from '@dial/shared';
import { bedtimeProjection, caffeineCurve } from '@dial/shared/engine/caffeine';
import { memo, useMemo, useRef } from 'react';
import { CaffeineCurve } from '@/components/CaffeineCurve/CaffeineCurve';
import { SectionCard } from '@/components/SectionCard/SectionCard';
import { bedtimeText, mgText } from '@/lib/caffeineText';
import { isFlat } from '@/lib/caffeineView';
import { useHour12 } from '@/lib/clock';
import { useInView } from '@/lib/useInView';
import { useMinuteWhile } from '@/lib/useMinute';
import { useUserSettings } from '@/lib/userSettings';

/** Older drinks have worn off before the curve starts, which is at most two days ago. */
const RECENT_MS = 5 * 86_400_000;

/**
 * What is active now and at bedtime, in words and as a curve. It alone goes on with the clock,
 * once a minute while it is on screen, so nothing else on the page is drawn again for it.
 */
export const CaffeineOutlook = memo(function CaffeineOutlook({
  entries,
  zone,
  today,
}: {
  entries: readonly CaffeineEntry[];
  zone: string;
  today: string;
}) {
  const { bedtime, bedtimeCutoffMg, caffeineHalfLifeHours } = useUserSettings();
  useHour12();
  const box = useRef<HTMLDivElement>(null);
  const minute = useMinuteWhile(useInView(box));
  // biome-ignore lint/correctness/useExhaustiveDependencies: The clock itself is read, not the minute: a drink just added must not lie ahead of it.
  const { curve, projection } = useMemo(() => {
    const now = Date.now();
    const outlook = {
      entries: entries.filter(({ consumedAt }) => Date.parse(consumedAt) > now - RECENT_MS),
      now,
      zone,
      bedtime,
      halfLifeHours: caffeineHalfLifeHours,
    };
    return {
      curve: caffeineCurve(outlook),
      projection: bedtimeProjection({ ...outlook, cutoffMg: bedtimeCutoffMg }),
    };
  }, [entries, zone, bedtime, bedtimeCutoffMg, caffeineHalfLifeHours, minute, today]);

  return (
    <div ref={box} className="empty:hidden">
      {!isFlat(curve) && (
        <SectionCard title="Active caffeine">
          <div className="flex flex-col gap-3">
            <p className="flex flex-wrap gap-x-5 gap-y-1 text-muted-foreground text-sm">
              <span>
                <Amount mg={curve.now.mg} /> active now
              </span>
              <span>
                <Amount mg={projection.mg} /> at {bedtimeText(projection.at, zone, today)}
                {projection.over && (
                  <span className="font-medium text-caffeine-over">, over your cutoff</span>
                )}
              </span>
            </p>
            <CaffeineCurve
              curve={curve}
              cutoffMg={bedtimeCutoffMg}
              isOver={projection.over}
              zone={zone}
              today={today}
            />
            <p className="text-muted-foreground text-xs">
              Estimates with a half-life of {caffeineHalfLifeHours.toLocaleString()} h, not medical
              advice.
            </p>
          </div>
        </SectionCard>
      )}
    </div>
  );
});

const Amount = ({ mg }: { mg: number }) => (
  <strong className="font-semibold text-foreground text-lg tabular-nums">{mgText(mg)}</strong>
);
