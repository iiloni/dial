import { tasteBucketSchema } from '@dial/shared';
import { ChoicePills, toggled } from '@/components/ChoicePills/ChoicePills';
import { FilterSheet } from '@/components/FilterSheet/FilterSheet';
import type { ActiveFilter } from '@/components/SearchBar/SearchBar';
import { TASTE_LABELS } from '@/components/TasteMark/TasteMark';
import {
  type HistoryFilters,
  type HistoryOptions,
  historyFilterCount,
  NO_HISTORY_FILTERS,
  type TasteFilter,
} from '@/lib/historyView';

const TASTE_NAMES: Record<TasteFilter, string> = { ...TASTE_LABELS, none: 'Not tasted' };
const TASTES = [...tasteBucketSchema.options, 'none' as const].map((value) => ({
  value,
  label: TASTE_NAMES[value],
}));

/** The short lists first: a bar has a few brewers, and many coffees after a year. */
const LISTS = [
  ['brewers', 'Brewer'],
  ['grinders', 'Grinder'],
  ['coffees', 'Coffee'],
  ['bags', 'Bag'],
] as const;

export function HistoryFilterSheet({
  open,
  onOpenChange,
  filters,
  onChange,
  options,
  showing,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  filters: HistoryFilters;
  onChange: (filters: HistoryFilters) => void;
  options: HistoryOptions;
  showing: string;
}) {
  return (
    <FilterSheet
      open={open}
      onOpenChange={onOpenChange}
      onClear={historyFilterCount(filters) > 0 ? () => onChange(NO_HISTORY_FILTERS) : undefined}
      showing={showing}
    >
      <ChoicePills
        legend="Taste"
        options={TASTES}
        chosen={filters.tastes}
        onToggle={(taste) => onChange({ ...filters, tastes: toggled(filters.tastes, taste) })}
      />
      {LISTS.map(
        ([list, legend]) =>
          // One of a kind narrows nothing.
          (options[list].length > 1 || filters[list].length > 0) && (
            <ChoicePills
              key={list}
              legend={legend}
              options={options[list]}
              chosen={filters[list]}
              onToggle={(id) => onChange({ ...filters, [list]: toggled(filters[list], id) })}
            />
          ),
      )}
    </FilterSheet>
  );
}

/** A chip for each filter that is on. */
export function activeFilters(
  filters: HistoryFilters,
  options: HistoryOptions,
  onChange: (filters: HistoryFilters) => void,
): ActiveFilter[] {
  return [
    ...LISTS.flatMap(([list]) =>
      filters[list].map((id) => ({
        key: `${list}:${id}`,
        // What has no brews left has no name here either.
        label: options[list].find(({ value }) => value === id)?.label ?? 'Gone',
        remove: () => onChange({ ...filters, [list]: toggled(filters[list], id) }),
      })),
    ),
    ...filters.tastes.map((taste) => ({
      key: `taste:${taste}`,
      label: TASTE_NAMES[taste],
      remove: () => onChange({ ...filters, tastes: toggled(filters.tastes, taste) }),
    })),
  ];
}
