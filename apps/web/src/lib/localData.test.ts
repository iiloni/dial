import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  deleteLocalDatabase: vi.fn(async (_userId: string, _goesOn: () => Promise<boolean>) => {}),
  deleteOutbox: vi.fn(async (_userId: string) => {}),
}));
vi.mock('./localStore', () => mocks);

const goesOn = async () => true;
let localData: typeof import('./localData');
beforeEach(async () => {
  localStorage.clear();
  vi.clearAllMocks();
  vi.resetModules();
  localData = await import('./localData');
});

it('leaves it to the page that has it open, and only for that account', async () => {
  const clear = vi.fn(async () => {});
  localData.registerLocalData('ada', clear);
  const kept = () => Object.keys(localStorage).sort();
  for (const user of ['ada', 'bob', 'eve']) localStorage.setItem(`dial-brew-timer:${user}`, '{}');
  for (const user of ['ada', 'bob']) {
    localStorage.setItem(`dial-cellar-filters:${user}`, '{}');
    localStorage.setItem(`dial-setup-skipped:${user}`, '[]');
  }
  for (const user of ['ada', 'bob']) {
    localStorage.setItem(`dial-brew-draft:${user}`, '{}');
    localStorage.setItem(`dial-brew-edit:${user}`, '{}');
  }
  await localData.clearLocalData('bob', goesOn);
  expect(kept()).toEqual([
    'dial-brew-draft:ada',
    'dial-brew-edit:ada',
    'dial-brew-timer:ada',
    'dial-brew-timer:eve',
    'dial-cellar-filters:ada',
    'dial-setup-skipped:ada',
  ]);
  expect(clear).not.toHaveBeenCalled();
  expect(mocks.deleteOutbox.mock.calls).toEqual([['bob']]);
  expect(mocks.deleteLocalDatabase.mock.calls).toEqual([['bob', goesOn]]);

  await localData.clearLocalData('ada', goesOn);
  expect(clear).toHaveBeenCalledExactlyOnceWith(goesOn);
  expect(kept()).toEqual(['dial-brew-timer:eve']);
  expect(mocks.deleteOutbox).toHaveBeenCalledTimes(1);
});

it('deletes the outbox even when the database cannot go, and says so', async () => {
  mocks.deleteLocalDatabase.mockRejectedValueOnce(new Error('In use'));
  await expect(localData.clearLocalData('bob', goesOn)).rejects.toThrow('In use');
  expect(mocks.deleteOutbox).toHaveBeenCalledWith('bob');
});
