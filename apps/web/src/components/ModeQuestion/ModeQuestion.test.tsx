import { act, fireEvent, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { askTaste, closeTaste } from '@/lib/tasteQuestion';
import { getUserSettings, updateUserSettings } from '@/lib/userSettings';
import { emptyBar, setMode, showAtBar } from '@/test/barRows';
import { ModeQuestion } from './ModeQuestion';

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

beforeEach(() => act(() => emptyBar()));

const question = () => screen.queryByRole('dialog', { name: 'How do you want to use Dial?' });

it('asks an account without a mode, and one tap answers', async () => {
  await showAtBar(<ModeQuestion />);
  expect(question()).toHaveFocus();
  fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' });
  expect(question()).toBeInTheDocument();
  await vi.waitFor(() =>
    expect(
      screen.getByText('One change at a time, with plain advice after each shot.'),
    ).toBeVisible(),
  );
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: /^Guided/ })));
  expect(getUserSettings().mode).toBe('guided');
  await vi.waitFor(() => expect(question()).toBeNull());
});

it('waits for how a shot tasted', async () => {
  act(() => askTaste('shot'));
  await showAtBar(<ModeQuestion />);
  expect(question()).toBeNull();
  act(() => closeTaste('shot'));
  expect(question()).toBeInTheDocument();
});

it('asks one that has changed something else, and none that has chosen', async () => {
  act(() => void updateUserSettings({ tempUnit: 'f' }));
  await showAtBar(<ModeQuestion />);
  expect(question()).toBeInTheDocument();
  // As another tab or device answers.
  act(() => void setMode('streamlined'));
  await vi.waitFor(() => expect(question()).toBeNull());
});
