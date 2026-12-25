import { act, fireEvent, render, screen } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { deleteBrew } from '@/lib/brews';
import { brewLogs } from '@/lib/synced/brewLogs';
import { askTaste, tasteQuestion } from '@/lib/tasteQuestion';
import { bagOf, emptyBar, gear, pull } from '@/test/barRows';
import { TasteSheet } from './TasteSheet';

vi.mock('@/lib/auth', async (original) => ({
  ...(await original<typeof import('@/lib/auth')>()),
  getSignedInUser: () => ({ id: 'ada' }),
}));
vi.mock('@/lib/syncedCollection', async () =>
  (await import('@/test/memoryCollections')).syncedCollectionMock(),
);
vi.mock('@/lib/collections', async () =>
  (await import('@/test/memoryCollections')).collectionsMock(),
);
MotionGlobalConfig.skipAnimations = true;

beforeEach(() =>
  act(() => {
    emptyBar();
    tasteQuestion.set(null);
  }),
);

async function ask(values: object = {}) {
  const { machine } = gear();
  const id = pull(bagOf('Kenya'), machine, values);
  await act(async () => {
    render(
      <TooltipProvider>
        <TasteSheet />
      </TooltipProvider>,
    );
  });
  await act(async () => askTaste(id));
  return id;
}

it('closes with the answer where there is no grind to set', async () => {
  const id = await ask();
  expect(screen.getByRole('dialog', { name: 'How did it taste?' })).toBeVisible();
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Watery' })));
  expect(brewLogs.get(id)?.tasteBucket).toBe('watery');
  expect(tasteQuestion.get()).toBeNull();
});

it('goes away with its brew', async () => {
  const id = await ask();
  await act(async () => void deleteBrew(id));
  expect(tasteQuestion.get()).toBeNull();
});
