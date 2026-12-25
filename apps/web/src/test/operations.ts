import type { createCollection, createTransaction, PendingMutation } from '@tanstack/react-db';
import type { ZodObject } from 'zod';
import type { Predict } from '../lib/collections';
import type { WriteRules } from '../lib/syncedCollection';
import type { appliedChanges } from '../lib/writeRequests';

/**
 * What tests of the operations in `lib` put in the place of the API, the synced collections and
 * `write`: collections in memory, where every change stays on screen as an unsent one does, and
 * what would be sent goes to `sent`. `collections.test.ts` tests the real `write`.
 */
export type Mocks = { sent: unknown[][]; rules: Map<string, unknown> };

type Definition = WriteRules & {
  id: string;
  version: number;
  schema: ZodObject;
  key: (row: object) => string;
};

export const mockApi = ({ sent }: Mocks) => ({
  api: new Proxy(
    {},
    {
      get:
        (_, name: string) =>
        (...values: unknown[]) => {
          sent.push([name, ...values]);
        },
    },
  ),
});

// These are given the modules of the test, which loads them again for each case.
export const mockSyncedCollection = (
  { rules: all }: Mocks,
  db: { createCollection: typeof createCollection },
) => ({
  syncedCollection: ({ id, schema, key, version: _, ...rules }: Definition) => {
    all.set(id, rules);
    return db.createCollection({
      id,
      schema,
      getKey: key,
      startSync: true,
      sync: { sync: ({ markReady }: { markReady: () => void }) => markReady() },
    });
  },
});

export const mockCollections = (
  { rules: all }: Mocks,
  lib: { createTransaction: typeof createTransaction; appliedChanges: typeof appliedChanges },
) => ({
  write(mutate: (predict: Predict) => void) {
    const transaction = lib.createTransaction({ autoCommit: false, mutationFn: async () => {} });
    const predicted = new Set<string>();
    transaction.mutate(() =>
      mutate((change) => {
        const before = new Set(transaction.mutations.map(({ globalKey }) => globalKey));
        change();
        for (const { globalKey } of transaction.mutations)
          if (!before.has(globalKey)) predicted.add(globalKey);
      }),
    );
    const own = transaction.mutations.filter(({ globalKey }) => !predicted.has(globalKey));
    if (predicted.size > 0 && own.length === 0) throw new Error('Nothing is sent.');
    for (const mutation of own as unknown as PendingMutation[]) {
      const rules = all.get(mutation.collection.id) as WriteRules;
      const key = String(mutation.key);
      // The outbox keeps a change as JSON.
      const kept = JSON.parse(
        JSON.stringify({ changes: mutation.changes, modified: mutation.modified }),
      );
      if (mutation.type === 'insert') rules.requests.insert?.(kept.modified);
      else if (mutation.type === 'delete') rules.requests.delete?.(key, mutation.original);
      else rules.requests.update?.(key, lib.appliedChanges(rules, { ...kept, type: 'update' }));
    }
    return transaction;
  },
});
