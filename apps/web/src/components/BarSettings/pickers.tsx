import { timeZoneOffset } from '@dial/shared';
import { useMemo, useState } from 'react';
import { SearchList } from '@/components/SearchList/SearchList';

type Props = { value: string; onChange: (value: string) => void };

/** The device's time zones, with the offset each has now. */
export function TimeZonePicker({ value, onChange }: Props) {
  const [now] = useState(() => Date.now());
  const options = useMemo(
    () =>
      // Some browsers omit UTC, and another device can have chosen a zone this one does not list.
      [...new Set(['UTC', value, ...Intl.supportedValuesOf('timeZone')])].map((zone) => ({
        value: zone,
        label: zone.replaceAll('_', ' '),
        detail: timeZoneOffset(zone, now),
      })),
    [value, now],
  );
  return <SearchList noun="time zones" options={options} value={value} onChange={onChange} />;
}

/** The device's currencies, named in its language. */
export function CurrencyPicker({ value, onChange }: Props) {
  const options = useMemo(() => {
    const names = new Intl.DisplayNames(undefined, { type: 'currency' });
    return [...new Set([value, ...Intl.supportedValuesOf('currency')])]
      .map((code) => ({ value: code, label: names.of(code) ?? code, detail: code }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [value]);
  return <SearchList noun="currencies" options={options} value={value} onChange={onChange} />;
}
