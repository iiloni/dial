import { parseTimestamptz, type TxidResponse } from '@dial/shared';
import { BackoffDefaults, type Row as ShapeRow, snakeCamelMapper } from '@electric-sql/client';
import {
  type PersistedCollectionPersistence,
  type PersistedSyncWrappedOptions,
  persistedCollectionOptions,
} from '@tanstack/db-sqlite-persistence-core';
import {
  type ElectricCollectionUtils,
  electricCollectionOptions,
} from '@tanstack/electric-db-collection';
import { type Collection, createCollection, withCollectionConfigFactory } from '@tanstack/react-db';
import type { z } from 'zod';
import { getAuthToken, isSigningOut, resolveSignedInUser } from './auth';
import { trackLocalRows } from './localRows';
import { openLocalDatabase, openOutbox } from './localStore';
import { getServerUrl } from './serverUrl';
import { shapeFetch } from './shapeFetch';
import { ShapeLogs } from './shapeLog';
import { MAX_WAIT_MS, retryingShape } from './shapeRetry';

// Collections read from and write to the signed-in user's store on this device, so the app
// shows and edits its data without a connection (ADR 0003).
export const user = await resolveSignedInUser();

/** Where each collection's stream is in its log. */
export const shapeLogs = new ShapeLogs();

export const [database, outbox] = await Promise.all([
  user ? openLocalDatabase(user.id, (id) => shapeLogs.of(id).startOver()) : null,
  openOutbox(user?.id ?? null, isSigningOut),
]);

/** Keeps nothing: without a database, collections live in memory. */
const memoryOnly: PersistedCollectionPersistence = {
  adapter: {
    loadSubset: async () => [],
    applyCommittedTx: async () => {},
    ensureIndex: async () => {},
  },
};
const persistence = database?.persistence ?? memoryOnly;

/**
 * Adds the database to a synced collection's options. The wrapper swaps in a `sync` that
 * serves rows from the database first and saves synced changes to it; the rest of the
 * options, and so the collection's types, stay as they were.
 */
function persisted<TOptions extends object>(options: TOptions, schemaVersion: number): TOptions {
  const wrapped = persistedCollectionOptions({
    ...shapeLogs.follow(options as PersistedSyncWrappedOptions<object, string | number>),
    persistence,
    schemaVersion,
  });
  const { id = '', sync } = wrapped;
  wrapped.sync = {
    ...sync,
    sync: shapeLogs.startingOver(id, (params) => {
      const running = sync.sync(params);
      return typeof running === 'object' ? running : { cleanup: running || undefined };
    }),
  };
  // Keep our wrapper when TanStack materializes a fresh adapter for the collection.
  return withCollectionConfigFactory(
    { ...(database ? trackLocalRows(wrapped) : wrapped) },
    () => persisted(options, schemaVersion) as unknown as typeof wrapped,
  ) as unknown as TOptions;
}

const shapeOptions = (id: string) => ({
  url: `${getServerUrl()}/api/shapes/${id}`,
  fetchClient: shapeLogs.fetchFor(id, retryingShape(shapeFetch)),
  // For the answers it still retries by itself, which say when to come back.
  backoffOptions: { ...BackoffDefaults, maxDelay: MAX_WAIT_MS },
  headers: { Authorization: () => `Bearer ${getAuthToken() ?? ''}` },
  columnMapper: snakeCamelMapper(),
  // Synced only where it is part of the key. Devices have one bar and never name it.
  transformer: <T>({ barId: _barId, ...row }: ShapeRow<T>): ShapeRow<T> => row,
  // Server times are kept as ISO strings, which compare in order (see `timestampSchema`).
  parser: { timestamptz: parseTimestamptz },
});

/** Sends a change. Null when it is none the server takes. */
type Request = Promise<TxidResponse> | null;

export type Mention = {
  /** The collection its row is in. */
  in: string;
  /** What the server works out from that row, such as its name. */
  follows?: readonly string[];
  /** An edit that cannot have the row leaves the field as it was, where null would lose that. */
  keepsOld?: boolean;
};

/** What the write engine (`collections.ts`) needs to know about a collection. */
export interface WriteRules {
  /**
   * The request for each kind of change, from what the outbox kept of it: rows and changes there
   * can be of an older build, so parse them with the request's schema. A kind left out is one the
   * app never makes.
   */
  requests: {
    insert?: (row: object) => Request;
    /** With the fields that changed, and those that travel `together` with them. */
    update?: (key: string, changes: object) => Request;
    delete?: (key: string, row: object) => Request;
  };
  /** What a row is called in the middle of a sentence: "the brew of House Espresso". */
  title: (row: object) => string;
  /**
   * The fields that name a row the server refuses a change without (404), each with the collection
   * that row is in. A dot leads into a field.
   */
  needs?: Readonly<Record<string, string>>;
  /** Those that name one it can do without: it stores null for a row that is gone. */
  mentions?: Readonly<Record<string, Mention>>;
  /** Those that name a row the server does not delete while this one is there (409). */
  holds?: Readonly<Record<string, string>>;
  /** Fields in grams, which the server changes by difference where a change is only predicted. */
  weights?: readonly string[];
  /** The groups of fields that are always sent and stored as one. */
  together?: readonly (readonly string[])[];
  /**
   * What a create sets on a row the server has already. Nothing, unless its request changes such a
   * row (an upsert).
   */
  insertSets?: (row: object) => object;
  /** Such a create's row without what it set, which is how the user has it once that is undone. */
  blank?: (row: object) => object;
}

export type SyncedCollection<TRow extends object = Record<string, unknown>> = Collection<
  TRow,
  string,
  ElectricCollectionUtils<TRow & ShapeRow<unknown>>
>;

interface Definition<TSchema extends z.ZodObject> extends Omit<WriteRules, 'title'> {
  /** Its name in the server's `SHAPES`. Queued writes name it too, so it never changes. */
  id: string;
  /**
   * Bump it whenever the columns the shape syncs change (in the server's `routes/shapes.ts` or
   * the shared schema). Devices then drop their copy of the collection and sync it again, rather
   * than reading rows of the old shape. Queued writes are kept apart from it and are still sent.
   */
  version: number;
  schema: TSchema;
  key: (row: z.output<TSchema>) => string;
  title: (row: z.output<TSchema>) => string;
}

export interface Synced extends WriteRules {
  collection: SyncedCollection;
}

const registry = new Map<string, Synced>();

/** Every synced collection by its id. */
export const syncedCollections: ReadonlyMap<string, Synced> = registry;

/**
 * Makes a collection that is synced through Electric, kept on the device and written through the
 * outbox. Each has a file of its own in `synced/`, and `docs/sync.md` says how to add one.
 */
export function syncedCollection<TSchema extends z.ZodObject>({
  id,
  version,
  schema,
  key,
  title,
  ...rules
}: Definition<TSchema>) {
  type Row = z.output<TSchema>;
  // The packages work a row's type out from a schema they know, which here is any.
  const options = electricCollectionOptions({
    id,
    schema: schema as z.ZodObject,
    getKey: (row) => key(row as Row),
    shapeOptions: shapeOptions(id),
    // Whether or not anything on screen reads it, so its rows are on the device before the user
    // goes offline, and a write's hand-over (`awaitTxId`) always has a stream to wait on.
    startSync: true,
    gcTime: 0,
  });
  const collection = createCollection(persisted(options, version)) as unknown;
  registry.set(id, {
    ...rules,
    title: (row) => title(row as Row),
    collection: collection as SyncedCollection,
  });
  return collection as SyncedCollection<Row>;
}
