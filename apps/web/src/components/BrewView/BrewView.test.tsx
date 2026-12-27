import { act, fireEvent, screen, within } from '@testing-library/react';
import { toast } from 'sonner';
import { beforeEach, expect, it, vi } from 'vitest';
import { updateBag } from '@/lib/bags';
import { updateBrewer } from '@/lib/brewers';
import { deleteBrew, updateBrew } from '@/lib/brews';
import { updateCaffeineEntry } from '@/lib/caffeine';
import { openedDetail } from '@/lib/detailView';
import { addBurrZeroEvent } from '@/lib/grinders';
import { haptics } from '@/lib/haptics';
import { bags } from '@/lib/synced/bags';
import { brewLogs } from '@/lib/synced/brewLogs';
import { caffeineEntries } from '@/lib/synced/caffeineEntries';
import { closeTaste, tasteQuestion } from '@/lib/tasteQuestion';
import { bagOf, emptyBar, gear, pull, showAtBar } from '@/test/barRows';
import BrewView from './BrewView';

vi.mock('@/lib/syncedCollection', async () =>
  (await import('@/test/memoryCollections')).syncedCollectionMock(),
);
vi.mock('@/lib/collections', async () =>
  (await import('@/test/memoryCollections')).collectionsMock(),
);
vi.mock('@/lib/auth', async () => ({
  ...(await vi.importActual<typeof import('@/lib/auth')>('@/lib/auth')),
  getSignedInUser: () => ({ id: 'ada' }),
}));
vi.mock('sonner', () => ({ toast: vi.fn() }));

beforeEach(() => {
  emptyBar();
  vi.mocked(toast).mockClear();
});

function show(id: string) {
  openedDetail.set({ kind: 'brew', id });
  return showAtBar(<BrewView id={id} />);
}
const fact = (name: string) =>
  screen.queryByText(name, { selector: 'dt' })?.nextSibling?.textContent;
const shots = () =>
  within(screen.getByRole('list', { name: 'Shots' }))
    .getAllByRole('button')
    .map(({ textContent }) => textContent);
const on = (day: number) => `2026-01-${day}T08:00:00.000Z`;

it('shows what a brew was logged with, whatever became of it since', async () => {
  const { grinderId, machine } = gear();
  const bagId = bagOf('Kenya', { priceCents: 2000, roastDate: '2026-01-08' });
  const id = pull(bagId, machine, { grinderId, grindSetting: 4.3, tasteBucket: 'sour', rating: 3 });
  updateBrewer(machine, { name: 'Renamed' });
  updateBag(bagId, { priceCents: 9900, currency: 'USD', roastDate: null });
  updateCaffeineEntry(id, { servings: 0.5 });
  await show(id);
  expect(screen.getByRole('heading', { name: 'Kenya' })).toBeVisible();
  expect(screen.getByText('18 g → 36 g · 4.3 · 29 s')).toBeVisible();
  expect(screen.getByText('Sour / Sharp')).toBeVisible();
  expect(fact('Brewer')).toBe('Machine');
  expect(fact('Grinder')).toBe('Niche');
  expect(fact('Ratio')).toBe('1:2.0');
  expect(fact('Cost')).toBe('$1.44');
  expect(fact('Age of the beans')).toMatch(/^12\.\d days$/);
  expect(fact('Caffeine')).toBe('188 mg, of which you had 94 mg');
  // Alone, it has no session to show.
  expect(screen.queryByRole('list', { name: 'Shots' })).toBeNull();
});

it('compares each shot with the one before it, over a deleted one and a moved zero', async () => {
  const { grinderId, machine } = gear();
  const bagId = bagOf('Kenya');
  const pulled = (day: number, grindSetting: number, previousBrewId: string | null) =>
    pull(bagId, machine, { grinderId, grindSetting, previousBrewId, brewedAt: on(day) });
  const first = pulled(12, 4.5, null);
  const second = pulled(13, 4.4, first);
  const third = pulled(14, 4.1, second);
  addBurrZeroEvent({
    grinderId,
    eventType: 'adjust_zero',
    occurredAt: on(15),
    zeroOffsetDelta: 1,
  });
  const fourth = pulled(16, 5.1, third);
  deleteBrew(second);
  await show(fourth);
  expect(screen.getByText('Shot 3 of 3')).toBeVisible();
  const [one, two, three] = shots();
  expect(one).toMatch(/^The first shot/);
  expect(two).toMatch(/^0\.4 finer/);
  expect(three).toMatch(/^Same grind on the new zero/);
});

it('folds a long session around the open shot', async () => {
  const { machine } = gear();
  const bagId = bagOf('Kenya');
  const ids: string[] = [];
  for (let day = 10; day < 22; day++)
    ids.push(pull(bagId, machine, { previousBrewId: ids.at(-1) ?? null, brewedAt: on(day) }));
  await show(ids[8] ?? '');
  expect(shots()).toHaveLength(6);
  fireEvent.click(screen.getByRole('button', { name: '4 earlier' }));
  fireEvent.click(screen.getByRole('button', { name: '2 later' }));
  expect(shots()).toHaveLength(12);
});

it('deletes at once, and Undo brings back the weight and the caffeine', async () => {
  const { machine } = gear();
  const bagId = bagOf('Kenya');
  const id = pull(bagId, machine);
  await show(id);
  expect(bags.get(bagId)?.remainingWeightGrams).toBe(232);
  const warning = vi.spyOn(haptics, 'warning');
  const success = vi.spyOn(haptics, 'success');
  act(() => screen.getByRole('button', { name: 'Delete brew' }).click());
  expect(warning).toHaveBeenCalledOnce();
  expect(success).not.toHaveBeenCalled();
  expect(bags.get(bagId)?.remainingWeightGrams).toBe(250);
  expect(caffeineEntries.get(id)?.deletedAt).not.toBeNull();
  const [said, options] = vi.mocked(toast).mock.lastCall ?? [];
  expect(said).toBe('Deleted the brew of Kenya');
  const action = options?.action as unknown as { onClick: () => void };
  act(() => action.onClick());
  expect(bags.get(bagId)?.remainingWeightGrams).toBe(232);
  expect(brewLogs.get(id)?.deletedAt).toBeNull();
  expect(caffeineEntries.get(id)?.deletedAt).toBeNull();
});

it('says what more than one serving came to', async () => {
  const { machine } = gear();
  const id = pull(bagOf('Kenya'), machine);
  updateCaffeineEntry(id, { servings: 2 });
  await show(id);
  expect(fact('Caffeine')).toBe('188 mg each, and you had 376 mg');
});

it('asks for a taste that was skipped', async () => {
  const { machine } = gear();
  const id = pull(bagOf('Kenya'), machine);
  await show(id);
  await act(async () => screen.getByRole('button', { name: 'How did it taste?' }).click());
  expect(tasteQuestion.get()).toEqual({ id });
  act(() => {
    closeTaste();
    updateBrew(id, {
      tasteBucket: 'watery',
      guidedRecommendation: null,
      guidedAccepted: null,
    });
  });
  expect(screen.getByText('Watery')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'How did it taste?' })).toBeNull();
});

it('opens the logger to brew it again or to edit it', async () => {
  const { machine } = gear();
  const id = pull(bagOf('Kenya'), machine);
  const { address } = await show(id);
  await act(async () => screen.getByRole('button', { name: 'Edit brew' }).click());
  expect(address()).toEqual({ path: '/brew', search: { edit: id } });
});
