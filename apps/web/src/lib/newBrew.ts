import type { Brewer } from '@dial/shared';
import type { Instant } from '@dial/shared/engine/days';
import type { BrewHistory } from '@dial/shared/engine/history';
import { nextBrew } from '@dial/shared/engine/nextBrew';
import { type BagFacts, historyBag } from './bagFacts';
import { type BrewDraft, draftOf, type Predict } from './brewForm';
import type { BrewSearch } from './brewSearch';

export type Bar = {
  bags: readonly BagFacts[];
  brewers: readonly Brewer[];
  history: BrewHistory;
};

/**
 * The bag and brewer an address of `/brew` asks for, each null while it is not known. A brew to make
 * again brings its own, unless the address names others. Beans that are gone are not brewed again,
 * nor is anything with a brewer that was put away: another has to be picked.
 */
export function pairOf({ bag, brewer, from }: BrewSearch, { bags, brewers, history }: Bar) {
  const again = from ? history.brew(from) : undefined;
  const bagId = bag ?? again?.bagId;
  const brewerId = brewer ?? again?.brewerId;
  return {
    facts: bags.find((each) => each.bag.id === bagId && each.bag.status !== 'finished') ?? null,
    brewer: brewers.find(({ id, archivedAt }) => id === brewerId && archivedAt === null) ?? null,
  };
}

/** The logger filled in for an address, or null without a bag and a brewer. */
export function newBrewDraft(
  brew: BrewSearch,
  bar: Bar,
  { id, at }: { id: string; at: Instant },
): BrewDraft | null {
  const { facts, brewer } = pairOf(brew, bar);
  return facts && brewer && filledIn(facts, brewer, brew, bar.history, { id, at });
}

/** The same for a bag and a brewer that are known, also ones that are finished or put away by now. */
export function filledIn(
  facts: BagFacts,
  brewer: Brewer,
  brew: BrewSearch,
  history: BrewHistory,
  { id, at }: { id: string; at: Instant },
): BrewDraft {
  const next = nextBrew({ bag: historyBag(facts), brewer, history, at, from: brew.from });
  return draftOf(next, { id, brew, archetype: brewer.archetype });
}

/** The predictor for a bag, as the brew is filled in. */
export const predictFor =
  (facts: BagFacts, { archetype }: Pick<Brewer, 'archetype'>, history: BrewHistory): Predict =>
  ({ grinderId, slowFed, freezeIntervalId }) =>
    history.startingGrind({
      bag: historyBag(facts),
      archetype,
      grinderId,
      slowFed,
      lot: freezeIntervalId ?? 'counter',
      at: Date.now(),
    });
