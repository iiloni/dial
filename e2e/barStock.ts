import { expect, type Page } from './fixtures';
import { APP_LOAD_TIMEOUT, signUp } from './helpers';

type Stock = {
  /** `frozen` grams go into a portion, and all of them make it a frozen bag. */
  bags: {
    name: string;
    opened?: boolean;
    grams?: number;
    frozen?: number;
    /** The grind of a shot that was pulled from it. */
    pulled?: number;
  }[];
};

/** Gear and bags, through the code their forms use. Returns the ids of the bags and the gear. */
export const stock = (page: Page, { bags }: Stock) =>
  page.evaluate(async (wanted) => {
    const { addCoffee } = await import(/* @vite-ignore */ '/src/lib/coffees.ts');
    const { addBag, freezeBag } = await import(/* @vite-ignore */ '/src/lib/bags.ts');
    const { addBrewer } = await import(/* @vite-ignore */ '/src/lib/brewers.ts');
    const { addGrinder } = await import(/* @vite-ignore */ '/src/lib/grinders.ts');
    const { logBrew } = await import(/* @vite-ignore */ '/src/lib/brews.ts');
    const { freezeIntervals } = await import(
      /* @vite-ignore */ '/src/lib/synced/freezeIntervals.ts'
    );
    const scale = { scaleMin: 0, scaleMax: 10, scaleStep: 0.1 };
    const grinderId: string = addGrinder({ name: 'Niche', ...scale });
    const machine: string = addBrewer({ name: 'Machine', archetype: 'espresso' });
    const v60: string = addBrewer({ name: 'V60', archetype: 'pour_over' });

    const ids: string[] = [];
    for (const { name, opened = true, grams = 250, frozen, pulled } of wanted) {
      const bagId = addBag({
        coffeeId: addCoffee({ name, roaster: 'Harbor' }),
        initialWeightGrams: grams,
        currency: 'EUR',
        roastDate: '2026-12-01',
        openedDate: opened ? '2026-12-10' : null,
      }) as string;
      ids.push(bagId);
      if (pulled !== undefined)
        logBrew({
          bagId,
          brewerId: machine,
          grinderId,
          grindSetting: pulled,
          brewedAt: new Date().toISOString(),
          drinkStyle: 'straight_espresso',
          doseGrams: 18,
          yieldGrams: 36,
          brewTimeSeconds: 29,
          tasteBucket: 'balanced',
        });
      if (frozen) freezeBag(bagId, { weightGrams: frozen });
    }
    const portions = [...freezeIntervals.values()] as { id: string; bagId: string }[];
    return {
      ids,
      portions: portions.map(({ id, bagId }) => ({ id, bagId })),
      grinderId,
      machine,
      v60,
    };
  }, bags);

/** Signs up at a bar with a grinder, two brewers and these bags. */
export async function openBar(page: Page, bags: Stock['bags']) {
  const account = await signUp(page);
  await expect(page.getByRole('heading', { name: 'Your bar is empty' })).toBeVisible({
    timeout: APP_LOAD_TIMEOUT,
  });
  return { account, ...(await stock(page, { bags })) };
}
