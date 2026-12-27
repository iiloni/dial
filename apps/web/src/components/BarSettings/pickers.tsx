import { timeZoneOffset } from '@dial/shared';
import { useMemo, useState } from 'react';
import { SearchList } from '@/components/SearchList/SearchList';

/** A zone as people read it: "America/New York". */
export const zoneName = (zone: string) => zone.replaceAll('_', ' ');

/** The same with how far it is from UTC: "America/New York (GMT-5)". */
export function zoneLabel(zone: string, at: Date | number) {
  const offset = timeZoneOffset(zone, at);
  return offset ? `${zoneName(zone)} (${offset})` : zoneName(zone);
}

type Props = { value: string; onChange: (value: string) => void };

/** The device's time zones, with the offset each has now. */
export function TimeZonePicker({ value, onChange }: Props) {
  const [now] = useState(() => Date.now());
  const options = useMemo(
    () =>
      // Some browsers omit UTC, and another device can have chosen a zone this one does not list.
      [...new Set(['UTC', value, ...Intl.supportedValuesOf('timeZone')])].map((zone) => ({
        value: zone,
        label: zoneName(zone),
        detail: timeZoneOffset(zone, now),
      })),
    [value, now],
  );
  return (
    <SearchList
      noun="time zones"
      none="No time zone matches."
      options={options}
      value={value}
      onChange={onChange}
    />
  );
}

/**
 * Codes with an X belong to no country, and most are no money either: gold, test codes, units of
 * account. Firefox lists them all. These are what several countries pay with.
 */
const isMoney = (code: string) =>
  !code.startsWith('X') || ['XAF', 'XCD', 'XCG', 'XOF', 'XPF'].includes(code);

/** The device's currencies, named in its language. */
export function CurrencyPicker({ value, onChange }: Props) {
  const options = useMemo(() => {
    const names = new Intl.DisplayNames(undefined, { type: 'currency' });
    return [...new Set([value, ...Intl.supportedValuesOf('currency').filter(isMoney)])]
      .map((code) => ({ value: code, label: names.of(code) ?? code, detail: code }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [value]);
  return (
    <SearchList
      noun="currencies"
      none="No currency matches."
      options={options}
      value={value}
      onChange={onChange}
    />
  );
}
