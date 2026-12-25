import type { ZodObject } from 'zod';
import type { Predict } from '@/lib/collections';
import type { WriteRules } from '@/lib/syncedCollection';

/**
 * The synced collections in memory, for tests of what is built on them: a write shows at once, as an
 * unsent one does, and nothing is sent. What is sent is tested in `lib/cellar.test.ts`.
 *
 *     vi.mock('@/lib/syncedCollection', async () =>
 *       (await import('@/test/memoryCollections')).syncedCollectionMock());
 *     vi.mock('@/lib/collections', async () =>
 *       (await import('@/test/memoryCollections')).collectionsMock());
 */
export async function syncedCollectionMock() {
  const { createCollection } = await import('@tanstack/react-db');
  type Definition = WriteRules & { id: string; schema: ZodObject; key: (row: object) => string };
  return {
    syncedCollection: ({ id, schema, key }: Definition) =>
      createCollection({
        id,
        schema,
        getKey: key,
        startSync: true,
        sync: { sync: ({ markReady }: { markReady: () => void }) => markReady() },
      }),
  };
}

export async function collectionsMock() {
  const { createTransaction } = await import('@tanstack/react-db');
  return {
    write(mutate: (predict: Predict) => void) {
      const transaction = createTransaction({ autoCommit: false, mutationFn: async () => {} });
      transaction.mutate(() => mutate((change) => change()));
      return transaction;
    },
  };
}
