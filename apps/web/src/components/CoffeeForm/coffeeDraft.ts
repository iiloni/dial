import {
  type CaffeineClass,
  COFFEE_FIELD_GROUPS,
  type Coffee,
  type Process,
  type RoastLevel,
  updateCoffeeSchema,
} from '@dial/shared';
import { PEAK_DAYS } from '@dial/shared/engine/defaults';
import { roundTo } from '@dial/shared/engine/rounding';
import { changedValues } from '@/lib/changedValues';

/** What the form of a coffee holds while it is filled in. */
export type CoffeeDraft = {
  name: string;
  roaster: string;
  roastLevel: RoastLevel | null;
  tastingNotes: string[];
  origins: string[];
  varietals: string[];
  process: Process | null;
  processNote: string;
  caffeineClass: CaffeineClass;
  /** For the class `custom`: caffeine as a percentage of the beans' weight. */
  caffeinePercent: number | null;
  /** Null while the roast level says it. */
  peak: { start: number; end: number } | null;
  notes: string;
};

export const newCoffeeDraft = (name = ''): CoffeeDraft => ({
  name,
  roaster: '',
  roastLevel: null,
  tastingNotes: [],
  origins: [],
  varietals: [],
  process: null,
  processNote: '',
  caffeineClass: 'arabica',
  caffeinePercent: null,
  peak: null,
  notes: '',
});

export const coffeeDraftOf = (coffee: Coffee): CoffeeDraft => ({
  name: coffee.name,
  roaster: coffee.roaster ?? '',
  roastLevel: coffee.roastLevel,
  tastingNotes: coffee.tastingNotes,
  origins: coffee.origins,
  varietals: coffee.varietals,
  process: coffee.process,
  processNote: coffee.processNote ?? '',
  caffeineClass: coffee.caffeineClass,
  caffeinePercent:
    coffee.customCaffeineFraction === null ? null : roundTo(coffee.customCaffeineFraction * 100, 2),
  peak:
    coffee.peakStartDays === null || coffee.peakEndDays === null
      ? null
      : { start: coffee.peakStartDays, end: coffee.peakEndDays },
  notes: coffee.notes ?? '',
});

/** The window a coffee of this roast has until it gets its own. */
export const usualPeak = (roastLevel: RoastLevel | null) => PEAK_DAYS[roastLevel ?? 'medium'];

export function coffeeErrors({ name, caffeineClass, caffeinePercent, peak }: CoffeeDraft) {
  return {
    ...(name.trim() === '' && { name: 'Give the coffee a name.' }),
    ...(caffeineClass === 'custom' &&
      caffeinePercent === null && { caffeine: 'Say how much caffeine the beans have.' }),
    ...(peak && peak.start >= peak.end && { peak: 'The last day has to be after the first.' }),
  };
}
export type CoffeeErrors = ReturnType<typeof coffeeErrors>;

/** The fields of a draft without errors. */
export const coffeeValues = (draft: CoffeeDraft) => ({
  name: draft.name.trim(),
  roaster: draft.roaster.trim() || null,
  roastLevel: draft.roastLevel,
  tastingNotes: draft.tastingNotes,
  origins: draft.origins,
  varietals: draft.varietals,
  process: draft.process,
  processNote: draft.processNote.trim() || null,
  caffeineClass: draft.caffeineClass,
  customCaffeineFraction:
    draft.caffeineClass === 'custom' ? roundTo((draft.caffeinePercent ?? 0) / 100, 4) : null,
  peakStartDays: draft.peak?.start ?? null,
  peakEndDays: draft.peak?.end ?? null,
  notes: draft.notes.trim() || null,
});

/** What a draft changes of the coffee it was made from, or null for nothing. */
export const coffeeChanges = (draft: CoffeeDraft, coffee: Coffee) =>
  changedValues(updateCoffeeSchema.parse(coffeeValues(draft)), coffee, COFFEE_FIELD_GROUPS);
