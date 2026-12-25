import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  deleteLocalDatabase: vi.fn(async (_userId: string) => {}),
  deleteOutbox: vi.fn(async (_userId: string) => {}),
}));
vi.mock('./localStore', () => mocks);

let localData: typeof import('./localData');
beforeEach(async () => {
  vi.clearAllMocks();
  vi.resetModules();
  localData = await import('./localData');
});

it('leaves it to the page that has it open, and only for that account', async () => {
  const clear = vi.fn(async () => {});
  localData.registerLocalData('ada', clear);
  await localData.clearLocalData('bob');
  expect(clear).not.toHaveBeenCalled();
  expect(mocks.deleteOutbox.mock.calls).toEqual([['bob']]);
  expect(mocks.deleteLocalDatabase.mock.calls).toEqual([['bob']]);

  await localData.clearLocalData('ada');
  expect(clear).toHaveBeenCalledOnce();
  expect(mocks.deleteOutbox).toHaveBeenCalledTimes(1);
});

it('deletes the outbox even when the database cannot go, and says so', async () => {
  mocks.deleteLocalDatabase.mockRejectedValueOnce(new Error('In use'));
  await expect(localData.clearLocalData('bob')).rejects.toThrow('In use');
  expect(mocks.deleteOutbox).toHaveBeenCalledWith('bob');
});
