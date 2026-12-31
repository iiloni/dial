import { randomUUID } from 'node:crypto';
import {
  API_PROTOCOL_HEADER,
  API_PROTOCOL_VERSION,
  createInviteResponseSchema,
  FALLBACK_TIME_ZONE,
  INVITE_HEADER,
  TIME_ZONE_HEADER,
} from '@dial/shared';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { AppType } from '../app';
import type { Db } from '../db/client';
import { migrationsFolder } from '../db/migrations';

const signupResponse = z.object({ user: z.object({ id: z.string(), role: z.string() }) });
const testPostgres = process.env.DIAL_TEST_POSTGRES;
const origin = 'http://localhost:3000';

// Run inside the worktree stack. Each suite migrates and drops its own empty database.
describe.skipIf(!testPostgres)('bars against Postgres', { timeout: 30_000 }, () => {
  const database = `dial_bars_test_${randomUUID().replaceAll('-', '')}`;
  let control: postgres.Sql;
  let sql: postgres.Sql;
  let db: Db;
  let app: AppType;
  let env: typeof import('../env').env;
  let barOf: typeof import('./bars').barOf;
  let admin: Awaited<ReturnType<typeof account>>;

  function request(
    path: string,
    { method = 'GET', body, token, headers }: RequestOptions = {},
  ): Promise<Response> {
    return Promise.resolve(
      app.request(`${origin}/api/${path}`, {
        method,
        headers: {
          [API_PROTOCOL_HEADER]: String(API_PROTOCOL_VERSION),
          'Content-Type': 'application/json',
          Origin: origin,
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
  }
  type RequestOptions = {
    method?: string;
    body?: unknown;
    token?: string;
    headers?: Record<string, string>;
  };

  const signup = (
    { zone, invite, ...more }: { zone?: string; invite?: string; [field: string]: unknown } = {},
    email = `${randomUUID()}@example.com`,
  ) =>
    request('auth/sign-up/email', {
      method: 'POST',
      body: { name: 'Someone', email, password: 'password123', ...more },
      headers: {
        ...(zone === undefined ? {} : { [TIME_ZONE_HEADER]: zone }),
        ...(invite === undefined ? {} : { [INVITE_HEADER]: invite }),
      },
    });

  async function account(zone?: string, more: { invite?: string; [field: string]: unknown } = {}) {
    const response = await signup({ zone, ...more });
    expect(response.status, await response.clone().text()).toBe(200);
    const { user } = signupResponse.parse(await response.json());
    const rows = await sql`SELECT b.id, b.time_zone FROM bars b
      JOIN bar_members m ON m.bar_id=b.id WHERE m.user_id=${user.id}`;
    expect(rows).toHaveLength(1);
    return {
      ...user,
      token: response.headers.get('set-auth-token')!,
      cookie: response.headers.get('set-cookie')!.split(';')[0]!,
      barId: rows[0]!.id as string,
      timeZone: rows[0]!.time_zone as string,
    };
  }

  async function invite() {
    const response = await request('admin/invites', {
      method: 'POST',
      body: {},
      token: admin.token,
    });
    return createInviteResponseSchema.parse(await response.json());
  }

  /** Every row an account is made of, to prove that a refused sign-up left none. */
  const rows = async () => ({
    users: await sql`SELECT id, name, role FROM "user" ORDER BY id`,
    accounts: await sql`SELECT id FROM account ORDER BY id`,
    sessions: await sql`SELECT id FROM session ORDER BY id`,
    bars: await sql`SELECT * FROM bars ORDER BY id`,
    members: await sql`SELECT * FROM bar_members ORDER BY bar_id, user_id`,
    invites: await sql`SELECT id, used_at, used_by FROM invites ORDER BY id`,
  });

  beforeAll(async () => {
    control = postgres(testPostgres!);
    await control`CREATE DATABASE ${control(database)}`;
    const url = new URL(testPostgres!);
    url.pathname = database;
    vi.stubEnv('DATABASE_URL', url.href);
    ({ env } = await import('../env'));
    const client = await import('../db/client');
    ({ sql, db } = client);
    await migrate(client.db, { migrationsFolder });
    ({ barOf } = await import('./bars'));
    app = (await import('../app')).createApp();
    env.REGISTRATION = 'closed';
    admin = await account('Europe/Berlin');
  }, 60_000);
  beforeEach(() => {
    env.REGISTRATION = 'open';
  });
  afterAll(async () => {
    await sql?.end();
    if (control) {
      await control`DROP DATABASE IF EXISTS ${control(database)} WITH (FORCE)`;
      await control.end();
    }
    vi.unstubAllEnvs();
  });

  describe('signing up', () => {
    it('makes a bar for the first admin, and for an invited and an open account', async () => {
      expect(admin).toMatchObject({ role: 'admin', timeZone: 'Europe/Berlin' });
      env.REGISTRATION = 'closed';
      expect((await signup()).status).toBe(403);
      const { token } = await invite();
      const invited = await account('Asia/Kathmandu', { invite: token });
      expect(invited).toMatchObject({ role: 'user', timeZone: 'Asia/Kathmandu' });
      expect((await signup({ invite: token })).status).toBe(403);
      env.REGISTRATION = 'open';
      const open = await account('America/Argentina/Buenos_Aires');
      expect(open.timeZone).toBe('America/Argentina/Buenos_Aires');
      expect(new Set([admin.barId, invited.barId, open.barId]).size).toBe(3);
    });

    it('starts a bar in UTC when the device names no zone', async () => {
      expect((await account()).timeZone).toBe(FALLBACK_TIME_ZONE);
    });

    it.each(['', 'Mars/Olympus', '+05:30', 'Etc/Unknown', 'x'.repeat(200)])(
      'starts a bar in UTC when the server does not know the zone %j',
      async (zone) => {
        expect((await account(zone)).timeZone).toBe(FALLBACK_TIME_ZONE);
      },
    );

    it.each([
      ['credential', 'account'],
      ['bar', 'bars'],
      ['membership', 'bar_members'],
      ['session', 'session'],
    ])('leaves nothing behind when the %s cannot be saved', async (_name, table) => {
      const { token } = await invite();
      const before = await rows();
      await sql`ALTER TABLE ${sql(table)} ADD CONSTRAINT refuse_new CHECK (false) NOT VALID`;
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});
      let response: Response;
      const email = `${randomUUID()}@example.com`;
      try {
        response = await signup({ invite: token }, email);
      } finally {
        log.mockRestore();
        await sql`ALTER TABLE ${sql(table)} DROP CONSTRAINT refuse_new`;
      }
      expect(response.ok).toBe(false);
      expect(response.headers.get('set-auth-token')).toBeNull();
      expect(await rows()).toEqual(before);
      // The same person can try again with the same invite.
      expect((await signup({ invite: token }, email)).status).toBe(200);
    });

    it('makes one bar when two sign-ups race for one address', async () => {
      const email = `${randomUUID()}@example.com`;
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});
      const responses = await Promise.all([signup({}, email), signup({}, email)]);
      log.mockRestore();
      expect(responses.filter((response) => response.ok)).toHaveLength(1);
      expect(
        await sql`SELECT m.bar_id FROM bar_members m JOIN "user" u ON u.id=m.user_id
          WHERE u.email=${email}`,
      ).toHaveLength(1);
      const orphans = await sql`SELECT id FROM bars WHERE id NOT IN
        (SELECT bar_id FROM bar_members)`;
      expect(orphans).toHaveLength(0);
    });

    it('takes neither a bar nor a role from the request', async () => {
      const barId = randomUUID();
      const made = await account('UTC', {
        barId,
        id: 'chosen',
        role: 'admin',
        bar: admin.barId,
      });
      expect(made.barId).not.toBe(barId);
      expect(made.barId).not.toBe(admin.barId);
      expect(made.id).not.toBe('chosen');
      expect(made.role).toBe('user');
    });
  });

  describe('isolation', () => {
    it('writes to no other bar or membership, by any route', async () => {
      const ada = await account('Asia/Kathmandu');
      const bob = await account('Pacific/Chatham');
      const before = await rows();
      const body = { barId: bob.barId, userId: ada.id, timeZone: 'UTC', members: [ada.id] };
      for (const token of [ada.token, admin.token]) {
        for (const path of [
          `bar/${bob.barId}`,
          `bar/${bob.barId}/members`,
          `bars/${bob.barId}`,
          `bars/${bob.barId}/members`,
          'bar-members',
        ]) {
          for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) {
            const response = await request(path, {
              method,
              body: method === 'GET' ? undefined : body,
              token,
            });
            expect(response.status, `${method} ${path}`).toBe(404);
          }
        }
        // `routes/bar.integration.test.ts` covers the one write a bar has.
        for (const method of ['POST', 'PUT', 'DELETE']) {
          expect((await request('bar', { method, body, token })).status, method).toBe(404);
        }
      }
      // Better Auth's own update takes no field but the ones it knows.
      await request('auth/update-user', {
        method: 'POST',
        body: { name: 'Someone', barId: bob.barId, role: 'admin', id: bob.id },
        token: ada.token,
      });
      expect(await rows()).toEqual(before);
      expect(await barOf(db, ada.id)).toBe(ada.barId);
      expect(await barOf(db, bob.id)).toBe(bob.barId);
    });

    it('lists no bar in the admin directory or an invite', async () => {
      // Only the names of the fields tell: a name or a random id can spell "bar" too.
      await account('Asia/Kathmandu', { name: 'Barista' });
      const bars = await sql`SELECT id FROM bars`;
      expect(bars.length).toBeGreaterThan(0);
      for (const path of ['admin/users?limit=100', 'admin/invites']) {
        const text = await (await request(path, { token: admin.token })).text();
        const fields = new Set<string>();
        JSON.parse(text, (field, value) => {
          fields.add(field);
          return value;
        });
        expect([...fields].filter((field) => /bar|timeZone/i.test(field))).toEqual([]);
        for (const { id } of bars) expect(text).not.toContain(id);
      }
    });

    it('gives no bar to an account without a membership, or without a session', async () => {
      const ada = await account('Asia/Kathmandu');
      const move = (token?: string) =>
        request(`bar?barId=${ada.barId}`, {
          method: 'PATCH',
          body: { timeZone: 'UTC' },
          token,
        });
      expect((await move()).status).toBe(401);
      expect((await move('not-a-token')).status).toBe(401);
      // The bare session token from the table, which a database dump would hold.
      const [session] = await sql`SELECT token FROM session WHERE user_id=${ada.id}`;
      expect((await move(session!.token)).status).toBe(401);

      await sql`DELETE FROM bar_members WHERE user_id=${ada.id}`;
      expect(await barOf(db, ada.id)).toBeNull();
      const response = await move(ada.token);
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: 'Account data not found' });
      const [bar] = await sql`SELECT time_zone FROM bars WHERE id=${ada.barId}`;
      expect(bar).toEqual({ time_zone: 'Asia/Kathmandu' });
    });

    it('ends an account with its bar and leaves the others', async () => {
      const ada = await account('Asia/Kathmandu');
      const bob = await account('Pacific/Chatham');
      const refused = await request(`admin/users/${bob.id}`, {
        method: 'DELETE',
        token: ada.token,
      });
      expect(refused.status).toBe(403);
      const response = await request(`admin/users/${ada.id}`, {
        method: 'DELETE',
        token: admin.token,
      });
      expect(response.status).toBe(200);
      expect(await sql`SELECT id FROM bars WHERE id=${ada.barId}`).toHaveLength(0);
      const move = { method: 'PATCH', body: { timeZone: 'UTC' } };
      expect((await request('bar', { ...move, token: ada.token })).status).toBe(401);
      expect((await request('bar', { ...move, token: bob.token })).status).toBe(200);
      expect(await barOf(db, bob.id)).toBe(bob.barId);
    });
  });
});
