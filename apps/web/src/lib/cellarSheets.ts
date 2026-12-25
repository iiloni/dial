import type { Bag, Coffee } from '@dial/shared';
import type { BagDraft } from '@/components/BagForm/bagDraft';
import type { CoffeeDraft } from '@/components/CoffeeForm/coffeeDraft';
import { haptics } from './haptics';
import { createStore } from './store';

/**
 * What can be filled in or asked about coffee, bags and portions, each a sheet over whatever page
 * is open. Any page opens one with `openCellarSheet`; `CellarSheets` in the shell shows it.
 */
export type CellarSheet =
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
