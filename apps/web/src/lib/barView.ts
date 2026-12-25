import type { Brewer, BrewLog } from '@dial/shared';
import { costPerCup } from '@dial/shared/engine/cost';
import type { Instant } from '@dial/shared/engine/days';
import type { BrewHistory } from '@dial/shared/engine/history';
import { type NextBrew, nextBrew } from '@dial/shared/engine/nextBrew';
import { type BagFacts, historyBag } from './bagFacts';
import { barOrder, brewerFor } from './barOrder';

/** How many brewers a card has rows for. The rest are behind Another brewer. */
const MOST_ROWS = 3;

/** A bag with one brewer: what was made last, and what Brew would start with. */
export type BrewerRow = {
  brewer: Brewer;
  /** Null for a pair that has not been used. */
  last: BrewLog | null;
  next: NextBrew;
};

/** A bag as the Bar shows it. */
export type BarBag = {
  facts: BagFacts;
  /** The brewers it was used with, the last used first. One to start with for a new bag. */
  rows: BrewerRow[];
  /** Every other brewer in use, by name. */
  others: Brewer[];
  /** In the minor unit of the bag's currency. */
  cupCents: number | null;
};

export type BarView = {
  /** Bags in use, in the order of the page. */
  open: BarBag[];
  frozen: BarBag[];
  /** Unopened ones, the oldest roast first. */
  resting: BagFacts[];
};

/** A bag and brewer, whether they were used together or not. */
export function brewerRow(
  facts: BagFacts,
  brewer: Brewer,
  history: BrewHistory,
  at: Instant,
): BrewerRow {
  const last = history.ofBag(facts.bag.id).find(({ brewerId }) => brewerId === brewer.id) ?? null;
  return { brewer, last, next: nextBrew({ bag: historyBag(facts), brewer, history, at }) };
}

/**
 * What is on the Bar, joined from the bags, the gear and every brew (docs/spec.md, "Bar"). `brewers`
 * are by name, and `bags` in the order of the Cellar.
 */
export function barView({
  bags,
  brewers,
  history,
  at,
}: {
  bags: readonly BagFacts[];
  brewers: readonly Brewer[];
  history: BrewHistory;
  at: Instant;
}): BarView {
  const usable = brewers.filter(({ archivedAt }) => archivedAt === null);
  const usableById = new Map(usable.map((brewer) => [brewer.id, brewer]));

  function barBag(facts: BagFacts): BarBag {
    const ofBag = history.ofBag(facts.bag.id);
    const used = new Set<Brewer>();
    for (const { brewerId } of ofBag) {
      const brewer = usableById.get(brewerId);
      if (brewer) used.add(brewer);
    }
    const first = used.size === 0 ? brewerFor(ofBag, usable) : null;
    const shown = first ? [first] : [...used].slice(0, MOST_ROWS);
    return {
      facts,
      rows: shown.map((brewer) => brewerRow(facts, brewer, history, at)),
      others: usable.filter((brewer) => !shown.includes(brewer)),
      cupCents: costPerCup(facts.bag, ofBag),
    };
  }

  const order = barOrder(history.brews);
  const inOrder = (status: BagFacts['bag']['status']) =>
    bags
      .filter(({ bag }) => bag.status === status)
      .sort((a, b) => order(a.bag, b.bag))
      .map(barBag);
  return {
    open: inOrder('active'),
    frozen: inOrder('frozen'),
    resting: bags
      .filter(({ bag }) => bag.status === 'resting')
      .sort(({ bag: a }, { bag: b }) =>
        (a.roastDate ?? '~') + a.id < (b.roastDate ?? '~') + b.id ? -1 : 1,
      ),
  };
}
