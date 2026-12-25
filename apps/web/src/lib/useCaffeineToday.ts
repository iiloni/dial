import { caffeineDay } from '@dial/shared/engine/caffeine';
import { useMemo } from 'react';
import { useCaffeineEntries } from './caffeine';
import { useAwaitingSync } from './syncStatus';
import { useBarZone, useToday } from './useCellar';
import { useUserSettings } from './userSettings';

/** Longer than any day, with the hours clocks go back by. Older drinks need no look at a calendar. */
const RECENT_MS = 48 * 3_600_000;

/** What the user has drunk today in the bar's zone, against their limit. */
export function useCaffeineToday() {
  const { entries, isLoading } = useCaffeineEntries();
  const { caffeineDailyLimitMg: limitMg } = useUserSettings();
  const zone = useBarZone();
  const today = useToday();
  const day = useMemo(() => {
    const since = Date.now() - RECENT_MS;
    const recent = entries.filter(({ consumedAt }) => Date.parse(consumedAt) > since);
    return caffeineDay(recent, today, zone, limitMg);
  }, [entries, today, zone, limitMg]);
  return { ...day, limitMg, isAwaited: useAwaitingSync(isLoading, entries.length) };
}
