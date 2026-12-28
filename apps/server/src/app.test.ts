import {
  API_PROTOCOL_HEADER,
  API_PROTOCOL_VERSION,
  healthSchema,
  INVITE_HEADER,
  SUPPORTED_API_PROTOCOLS,
  TIME_ZONE_HEADER,
} from '@dial/shared';
import { describe, expect, it } from 'vitest';
import { createApp, MAX_JSON_BODY_BYTES } from './app';

const app = createApp();
const request = (path: string, init: RequestInit = {}) => {
  const headers = new Headers(init.headers);
  headers.set(API_PROTOCOL_HEADER, String(API_PROTOCOL_VERSION));
  return app.request(path, { ...init, headers });
};

describe('api', () => {
  it('reports health', async () => {
    const res = await app.request('/api/health');
    expect(res.status).toBe(200);
    expect(healthSchema.parse(await res.json())).toEqual({ ok: true });
  });

  it('answers 404 for a route it does not have', async () => {
    expect((await request('/api/nothing')).status).toBe(404);
  });

  it('marks its answers, a refusal too, so that a device can tell them from a proxy’s', async () => {
    for (const [method, path, status] of [
      ['GET', 'health', 200],
      ['PATCH', 'bar', 401],
      ['GET', 'nothing', 404],
    ] as const) {
      const res = await request(`/api/${path}`, { method });
      expect(res.status, path).toBe(status);
      expect(res.headers.get(API_PROTOCOL_HEADER), path).toBe(String(API_PROTOCOL_VERSION));
    }
  });

  // Only by the mark does a device tell an ended session from a 401 of a proxy's.
  it.each([
    ['GET', 'shapes/bags?offset=-1'],
    ['POST', 'brews'],
    ['GET', 'account/sessions'],
    ['GET', 'admin/users'],
    ['GET', 'admin/backups'],
    ['POST', 'admin/backups/upload'],
    ['GET', 'admin/backups/backup.tar/download'],
    ['GET', 'updates'],
  ])('marks its 401 to %s %s, readable from the app', async (method, path) => {
    const res = await request(`/api/${path}`, { method, headers: { Origin: 'https://localhost' } });
    expect(res.status).toBe(401);
    expect(res.headers.get(API_PROTOCOL_HEADER)).toBe(String(API_PROTOCOL_VERSION));
    expect(res.headers.get('Access-Control-Expose-Headers')).toContain(API_PROTOCOL_HEADER);
  });

  it('rejects requests without a session', async () => {
    for (const [method, path] of [
      ['GET', 'admin/users'],
      ['GET', 'admin/invites'],
      ['PATCH', 'bar'],
      ['PATCH', 'user-settings'],
    ]) {
      expect((await request(`/api/${path}`, { method })).status, path).toBe(401);
    }
  });

  it('refuses a body over the limit', async () => {
    const res = await request('/api/auth/sign-in/email', {
      method: 'POST',
      body: 'x'.repeat(MAX_JSON_BODY_BYTES + 1),
    });
    expect(res.status).toBe(413);
  });

  it('lets the native app call it from its own origin, and no other origin', async () => {
    const preflight = (origin: string) =>
      app.request('/api/auth/sign-up/email', {
        method: 'OPTIONS',
        headers: { Origin: origin, 'Access-Control-Request-Method': 'POST' },
      });
    const allowed = await preflight('https://localhost');
    expect(allowed.headers.get('access-control-allow-origin')).toBe('https://localhost');
    const headers = allowed.headers.get('access-control-allow-headers');
    for (const name of [API_PROTOCOL_HEADER, INVITE_HEADER, TIME_ZONE_HEADER, 'Authorization']) {
      expect(headers).toContain(name);
    }
    const answer = await app.request('/api/health', { headers: { Origin: 'https://localhost' } });
    const exposed = answer.headers.get('access-control-expose-headers');
    // The client cannot follow a shape's log without the headers that say where it is.
    const electric = ['handle', 'offset', 'schema', 'cursor', 'up-to-date'];
    for (const name of [
      'set-auth-token',
      'X-Retry-After',
      API_PROTOCOL_HEADER,
      ...electric.map((header) => `electric-${header}`),
    ]) {
      expect(exposed).toContain(name);
    }
    const refused = await preflight('https://elsewhere.example');
    expect(refused.headers.get('access-control-allow-origin')).toBeNull();
  });
});

describe('protocol gate', () => {
  it('advertises the supported range without a protocol header', async () => {
    const res = await app.request('/api/compatibility');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(SUPPORTED_API_PROTOCOLS);
  });

  it.each([
    ['a missing header', undefined],
    ['a newer client', String(SUPPORTED_API_PROTOCOLS.max + 1)],
    ['an older client', String(SUPPORTED_API_PROTOCOLS.min - 1)],
    ['a malformed header', '1.5'],
  ])('refuses data requests from %s', async (_name, header) => {
    for (const path of ['/api/bar', '/api/admin/users', '/api/nothing']) {
      const res = await app.request(path, {
        headers: header === undefined ? {} : { [API_PROTOCOL_HEADER]: header },
      });
      expect(res.status).toBe(426);
      expect(await res.json()).toMatchObject({
        code: 'INCOMPATIBLE_PROTOCOL',
        protocol: SUPPORTED_API_PROTOCOLS,
      });
    }
  });
});
