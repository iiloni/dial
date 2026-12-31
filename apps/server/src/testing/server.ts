import { randomUUID } from 'node:crypto';
import {
  API_PROTOCOL_HEADER,
  API_PROTOCOL_VERSION,
  parseTimestamptz,
  TIME_ZONE_HEADER,
  txidResponseSchema,
} from '@dial/shared';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { expect, vi } from 'vitest';
import { z } from 'zod';
import { migrationsFolder } from '../db/migrations';

/** Set inside a worktree stack (docker-compose.dev.yml), where there is a Postgres to use. */
export const testPostgres = process.env.DIAL_TEST_POSTGRES;

const signupResponse = z.object({ user: z.object({ id: z.string() }) });
const origin = 'http://localhost:3000';

export interface TestAccount {
  id: string;
  barId: string;
  token: string;
  cookie: string;
}

export interface RequestOptions {
  method?: string;
  body?: unknown;
  as?: TestAccount;
  headers?: Record<string, string>;
}

export type TestServer = Awaited<ReturnType<typeof startTestServer>>;

/** For the hook that waits for its turn, behind all of another file's restores. */
export const TURN_TIMEOUT = 180_000;

/**
 * Waits until no other test file restores backups, and answers what ends this one's turn. They
 * share a Postgres, where every restore clears what a killed one left, whichever file's it was.
 */
export async function takeRestoreTurn() {
  const lock = postgres(testPostgres!, { max: 1, max_lifetime: null });
  await lock`SELECT pg_advisory_lock(hashtext('dial-restore-tests'))`;
  return () => lock.end();
}

/** The app on an empty database of its own, which `stop` drops. */
export async function startTestServer(name: string) {
  const database = `dial_${name}_test_${randomUUID().replaceAll('-', '')}`;
  const control = postgres(testPostgres!);
  await control`CREATE DATABASE ${control(database)}`;
  const url = new URL(testPostgres!);
  url.pathname = database;
  vi.stubEnv('DATABASE_URL', url.href);
  const { env } = await import('../env');
  env.REGISTRATION = 'open';
  env.ELECTRIC_SECRET = 'electric-secret';
  const client = await import('../db/client');
  const { sql, db } = client;
  await migrate(db, { migrationsFolder });
  const app = (await import('../app')).createApp();
  const { SHAPES: shapes } = await import('../routes/shapes');

  function request(
    path: string,
    { body, as, headers, method = body === undefined ? 'GET' : 'POST' }: RequestOptions = {},
  ): Promise<Response> {
    return Promise.resolve(
      app.request(`${origin}/api/${path}`, {
        method,
        headers: {
          [API_PROTOCOL_HEADER]: String(API_PROTOCOL_VERSION),
          'Content-Type': 'application/json',
          Origin: origin,
          ...(as ? { Authorization: `Bearer ${as.token}` } : {}),
          ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
  }

  async function account(zone: string): Promise<TestAccount> {
    const response = await request('auth/sign-up/email', {
      body: { name: '', email: `${randomUUID()}@example.com`, password: 'password123' },
      headers: { [TIME_ZONE_HEADER]: zone },
    });
    const { user } = signupResponse.parse(await response.json());
    const [bar] = await sql`SELECT bar_id FROM bar_members WHERE user_id=${user.id}`;
    return {
      id: user.id,
      barId: bar!.bar_id as string,
      token: response.headers.get('set-auth-token')!,
      cookie: response.headers.get('set-cookie')!.split(';')[0]!,
    };
  }

  async function stop() {
    await sql.end();
    // The `postgres` package can still open a connection after `end`: one that was cut off is opened
    // again up to 20 seconds later, and `end` with a timeout doesn't call that off.
    await control`DROP DATABASE IF EXISTS ${control(database)} WITH (FORCE)`;
    await control.end();
    vi.unstubAllEnvs();
  }

  return { sql, db, shapes, app, origin, request, account, stop };
}

/** The txid a write answered with. */
export async function expectTxid(answer: Response | Promise<Response>, status = 200) {
  const response = await answer;
  expect(response.status, await response.clone().text()).toBe(status);
  return txidResponseSchema.strict().parse(await response.json()).txid;
}

/**
 * The rule every edit route is held to: an edit sent again changes nothing but still moves the
 * row's `updated_at`, by as much as a device can see, and answers the txid that moved it.
 */
export async function expectEditTouchesRow(
  edit: () => Promise<Response>,
  row: () => Promise<Record<string, unknown> | undefined>,
) {
  const answers = [];
  let before = await row();
  for (let sent = 0; sent < 3; sent++) {
    const txid = await expectTxid(edit());
    const after = await row();
    expect(String(txid)).toBe(after!.xmin);
    if (before) expect(time(after!.updated_at)).toBeGreaterThan(time(before.updated_at));
    if (sent > 0) {
      const { updated_at: _, xmin: __, ...rest } = after!;
      expect(before).toMatchObject(rest);
    }
    before = after;
    answers.push(txid);
  }
  expect(new Set(answers).size).toBe(3);
}

/** A timestamp as a device reads it: in whole milliseconds. */
const time = (value: unknown) => Date.parse(parseTimestamptz(String(value)));
