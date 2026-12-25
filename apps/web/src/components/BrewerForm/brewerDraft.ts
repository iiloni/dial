import { type Archetype, type Brewer, updateBrewerSchema } from '@dial/shared';
import { roundTo } from '@dial/shared/engine/rounding';
import { changedValues } from '@/lib/changedValues';
import type { CommonBrewer } from './commonBrewers';

/** What the form of a brewer holds while it is filled in. */
export type BrewerDraft = {
  name: string;
  basketGrams: number | null;
  waterTempC: number | null;
  ratio: number | null;
  /** The share of the caffeine it gets out. Null while it is what its archetype does. */
  extractionPercent: number | null;
};

export type NewBrewerDraft = {
  /** Null while it is being picked, which comes first. */
  archetype: Archetype | null;
  /** What was picked last, by its name in the list. */
  kind: string | null;
  brewer: BrewerDraft;
};

const EMPTY: BrewerDraft = {
  name: '',
  basketGrams: null,
  waterTempC: null,
  ratio: null,
  extractionPercent: null,
};

export const newBrewerDraft = (): NewBrewerDraft => ({
  archetype: null,
  kind: null,
  brewer: EMPTY,
});

const percentOf = (factor: number | null) => (factor === null ? null : roundTo(factor * 100, 0));

/** What a brewer of a common kind starts with (docs/spec.md, "Gear"). */
export const brewerDraftOfKind = (kind: CommonBrewer): BrewerDraft => ({
  name: kind.name,
  basketGrams: kind.basketGrams ?? null,
  waterTempC: kind.waterTempC ?? null,
  ratio: kind.ratio ?? null,
  extractionPercent: percentOf(kind.extraction ?? null),
});

/** One of an archetype that is not in the list. Without values of its own, its archetype's count. */
export const otherBrewerDraft = (): BrewerDraft => EMPTY;

export const brewerDraftOf = (brewer: Brewer): BrewerDraft => ({
  name: brewer.name,
  basketGrams: brewer.defaultBasketGrams,
  waterTempC: brewer.defaultWaterTempC,
  ratio: brewer.defaultTargetRatio,
  extractionPercent: percentOf(brewer.extractionFactorOverride),
});

export const brewerErrors = ({ name }: BrewerDraft): { name?: string } =>
  name.trim() === '' ? { name: 'Give the brewer a name.' } : {};
export type BrewerErrors = ReturnType<typeof brewerErrors>;

/** The fields of a draft without errors. */
export const brewerValues = (draft: BrewerDraft) => ({
  name: draft.name.trim(),
  defaultBasketGrams: draft.basketGrams,
  defaultWaterTempC: draft.waterTempC,
  defaultTargetRatio: draft.ratio,
  extractionFactorOverride:
    draft.extractionPercent === null ? null : roundTo(draft.extractionPercent / 100, 2),
});

/** What a draft changes of the brewer it was made from, or null for nothing. */
export const brewerChanges = (draft: BrewerDraft, brewer: Brewer) =>
  changedValues(updateBrewerSchema.parse(brewerValues(draft)), brewer);
