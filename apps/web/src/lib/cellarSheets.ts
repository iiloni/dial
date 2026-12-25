import type { Bag, Brewer, BurrZeroEvent, Coffee, Grinder } from '@dial/shared';
import type { BagDraft } from '@/components/BagForm/bagDraft';
import type { BrewerDraft, NewBrewerDraft } from '@/components/BrewerForm/brewerDraft';
import type { LogDraft } from '@/components/BurrLog/logDraft';
import type { CoffeeDraft } from '@/components/CoffeeForm/coffeeDraft';
import type { GrinderDraft } from '@/components/GrinderForm/grinderDraft';
import { haptics } from './haptics';
import { createStore } from './store';

/**
 * What can be filled in or asked about the cellar and the gear, each a sheet over whatever page is
 * open. Any page opens one with `openCellarSheet`; `CellarSheets` in the shell shows it.
 */
export type CellarSheet = BeanSheet | GearSheet;

export type BeanSheet =
  /** Without a coffee, it is picked or made first. A draft is one that was closed unsaved. */
  | { kind: 'newBag'; coffeeId?: string; draft?: NewBagDraft }
  | { kind: 'editBag'; id: string; kept?: Kept<BagDraft, Bag> }
  | { kind: 'editCoffee'; id: string; kept?: Kept<CoffeeDraft, Coffee> }
  | { kind: 'adjust'; id: string }
  | { kind: 'freeze'; id: string }
  /** The next two are about a portion, by its own id. */
  | { kind: 'thaw'; id: string }
  | { kind: 'editPortion'; id: string }
  /** Asked only while beans are left in its freezer. */
  | { kind: 'finish'; id: string }
  | { kind: 'deleteBag'; id: string }
  | { kind: 'deleteCoffee'; id: string };

export type GearSheet =
  | { kind: 'newGrinder'; draft?: GrinderDraft }
  | { kind: 'editGrinder'; id: string; kept?: Kept<GrinderDraft, Grinder> }
  | { kind: 'deleteGrinder'; id: string }
  /** Swap burrs or Adjust zero point, on the grinder of this id. */
  | { kind: 'swapBurrs' | 'adjustZero'; id: string; draft?: LogDraft }
  /** By the id of the entry. */
  | { kind: 'editLogEntry'; id: string; kept?: Kept<LogDraft, BurrZeroEvent> }
  | { kind: 'newBrewer'; draft?: NewBrewerDraft }
  | { kind: 'editBrewer'; id: string; kept?: Kept<BrewerDraft, Brewer> }
  | { kind: 'deleteBrewer'; id: string };

const GEAR_KINDS: ReadonlySet<string> = new Set<GearSheet['kind']>([
  'newGrinder',
  'editGrinder',
  'deleteGrinder',
  'swapBurrs',
  'adjustZero',
  'editLogEntry',
  'newBrewer',
  'editBrewer',
  'deleteBrewer',
]);
export const isGearSheet = (sheet: CellarSheet): sheet is GearSheet => GEAR_KINDS.has(sheet.kind);

/** A form that was closed unsaved, with the row it was about as it was when it opened. */
export type Kept<Draft, Row> = { draft: Draft; before: Row };

export type NewBagDraft = {
  /** One of the bar's, a new one, or null while neither is picked. */
  coffeeId: string | 'new' | null;
  coffee: CoffeeDraft;
  bag: BagDraft;
};

export const cellarSheet = createStore<CellarSheet | null>(null);

export function openCellarSheet(sheet: CellarSheet) {
  haptics.toggle();
  cellarSheet.set(sheet);
}

export const closeCellarSheet = () => cellarSheet.set(null);
