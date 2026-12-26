import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { env } from '../env';
import * as schema from './schema';
import { nudgeWalAfterCommits } from './walNudge';

/**
 * It cannot send or read a Postgres array, and `sql.reserve()` may never answer: nothing on the
 * server uses either. The library would ask for the types of arrays by itself as each connection
 * opens, and one cut off just then would throw where nobody catches it, and stop the server.
 */
export const sql = postgres(env.DATABASE_URL, { fetch_types: false });
nudgeWalAfterCommits(sql);

export const db = drizzle(sql, { schema, casing: 'snake_case' });

export type Db = typeof db;
export type Transaction = Parameters<Parameters<Db['transaction']>[0]>[0];
