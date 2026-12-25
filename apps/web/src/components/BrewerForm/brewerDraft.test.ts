import { type Brewer, createBrewerSchema } from '@dial/shared';
import { expect, it } from 'vitest';
import { brewerChanges, brewerDraftOf, brewerDraftOfKind, brewerValues } from './brewerDraft';
import { COMMON_BREWERS } from './commonBrewers';

const id = '01a24457-c7a3-798a-8910-aaa9ac981e9a';
const times = { createdAt: '2026-12-01T08:00:00.000Z', updatedAt: '2026-12-01T08:00:00.000Z' };

it('makes every common brewer as the form is', () => {
  for (const kind of COMMON_BREWERS) {
    const values = { ...brewerValues(brewerDraftOfKind(kind)), archetype: kind.archetype, id };
    expect(createBrewerSchema.parse(values)).toMatchObject({
      name: kind.name,
      defaultBasketGrams: kind.basketGrams ?? null,
      defaultWaterTempC: kind.waterTempC ?? null,
      defaultTargetRatio: kind.ratio ?? null,
      extractionFactorOverride: kind.extraction ?? null,
    });
  }
});

it('sends only what an edit changed', () => {
  const [machine] = COMMON_BREWERS as [(typeof COMMON_BREWERS)[number]];
  const values = brewerValues(brewerDraftOfKind(machine));
  const brewer: Brewer = {
    ...createBrewerSchema.parse({ ...values, archetype: 'espresso', id }),
    archivedAt: null,
    ...times,
  };
  const draft = brewerDraftOf(brewer);
  expect(brewerChanges(draft, brewer)).toBeNull();
  expect(brewerChanges({ ...draft, basketGrams: null, extractionPercent: 72 }, brewer)).toEqual({
    defaultBasketGrams: null,
    extractionFactorOverride: 0.72,
  });
});
