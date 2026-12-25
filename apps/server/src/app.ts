import {
  API_PROTOCOL_HEADER,
  type Health,
  INVITE_HEADER,
  SUPPORTED_API_PROTOCOLS,
  TIME_ZONE_HEADER,
} from '@dial/shared';
import { getConnInfo } from '@hono/node-server/conninfo';
import { type Context, Hono } from 'hono';
import { cors } from 'hono/cors';
import { auth } from './auth';
import { isRestoring } from './backups/service';
import type { AppEnv } from './context';
import { env, NATIVE_APP_ORIGINS } from './env';
import { bodyLimit } from './lib/bodyLimit';
import { CLIENT_IP_HEADER, clientIp, proxyList } from './lib/clientIp';
import { markAnswer, requireCompatibleProtocol } from './lib/protocol';
import { requestLogger } from './lib/requestLogger';
import { accountRoutes } from './routes/account';
import { adminRoutes } from './routes/admin';
import { backupDownloadRoutes } from './routes/backups';
import { bagRoutes } from './routes/bags';
import { barRoutes } from './routes/bar';
import { brewerRoutes } from './routes/brewers';
import { brewRoutes } from './routes/brews';
import { burrZeroEventRoutes } from './routes/burrZeroEvents';
import { caffeineEntryRoutes } from './routes/caffeineEntries';
import { coffeeRoutes } from './routes/coffees';
import { freezeIntervalRoutes } from './routes/freezeIntervals';
import { grinderRoutes } from './routes/grinders';
import { shapeRoutes } from './routes/shapes';
import { updateRoutes } from './routes/updates';
import { userSettingsRoutes } from './routes/userSettings';

/** JSON bodies are read into memory whole. */
export const MAX_JSON_BODY_BYTES = 1024 * 1024;

const trustedProxies = proxyList(env.TRUSTED_PROXIES);

function clientAddress(c: Context) {
  let peer: string | undefined;
  try {
    peer = getConnInfo(c).remote.address;
  } catch {
    // No socket: a request made in a test.
  }
  return clientIp(peer, c.req.header('x-forwarded-for'), trustedProxies);
}

/** Better Auth trusts only the client address read from the connection and trusted proxies. */
function withClientIp(c: Context) {
  const headers = new Headers(c.req.raw.headers);
  const ip = clientAddress(c);
  headers.delete(CLIENT_IP_HEADER);
  if (ip) headers.set(CLIENT_IP_HEADER, ip);
  return new Request(c.req.raw, { headers });
}

export function createApp() {
  const app = new Hono<AppEnv>();

  if (env.NODE_ENV !== 'test') app.use(requestLogger);

  app.use(
    '/api/*',
    cors({
      origin: [...NATIVE_APP_ORIGINS, ...env.TRUSTED_ORIGINS],
      credentials: true,
      allowHeaders: [
        'Content-Type',
        'Authorization',
        API_PROTOCOL_HEADER,
        INVITE_HEADER,
        TIME_ZONE_HEADER,
      ],
      exposeHeaders: [
        'set-auth-token',
        'electric-offset',
        'electric-handle',
        'electric-schema',
        'electric-cursor',
        'electric-up-to-date',
        'Retry-After',
        // Better Auth's rate limit says how long to wait in a header of its own.
        'X-Retry-After',
        API_PROTOCOL_HEADER,
      ],
    }),
  );
  app.use('/api/*', markAnswer);
  // A restore replaces every table. Requests wait it out with an error that devices try again,
  // instead of reading or writing rows on their way out. The two that read none still answer.
  app.use('/api/*', async (c, next) => {
    if (isRestoring() && !['/api/health', '/api/compatibility'].includes(c.req.path)) {
      c.header('Retry-After', '3');
      return c.json({ error: 'Dial is restoring a backup. Try again in a moment.' }, 503);
    }
    await next();
  });
  // A browser downloads a backup from a plain link, which sends no protocol header.
  app.route('/api/admin/backups', backupDownloadRoutes);
  app.use('/api/*', requireCompatibleProtocol);
  const jsonBodyLimit = bodyLimit(MAX_JSON_BODY_BYTES);
  // An uploaded backup is streamed to disk rather than read into memory.
  app.use('/api/*', (c, next) =>
    c.req.path === '/api/admin/backups/upload' ? next() : jsonBodyLimit(c, next),
  );

  app.get('/api/compatibility', (c) => {
    c.header('Cache-Control', 'no-store');
    return c.json(SUPPORTED_API_PROTOCOLS);
  });

  app.on(['GET', 'POST'], '/api/auth/*', (c) => auth.handler(withClientIp(c)));

  app.use('/api/*', async (c, next) => {
    const result = await auth.api.getSession({ headers: c.req.raw.headers });
    c.set('user', result?.user ?? null);
    c.set('session', result?.session ?? null);
    await next();
  });

  const api = app
    .basePath('/api')
    .get('/health', (c) => c.json({ ok: true } satisfies Health))
    .route('/account', accountRoutes)
    .route('/admin', adminRoutes)
    .route('/bags', bagRoutes)
    .route('/bar', barRoutes)
    .route('/brewers', brewerRoutes)
    .route('/brews', brewRoutes)
    .route('/burr-zero-events', burrZeroEventRoutes)
    .route('/caffeine-entries', caffeineEntryRoutes)
    .route('/coffees', coffeeRoutes)
    .route('/freeze-intervals', freezeIntervalRoutes)
    .route('/grinders', grinderRoutes)
    .route('/shapes', shapeRoutes)
    .route('/updates', updateRoutes)
    .route('/user-settings', userSettingsRoutes);

  return api;
}

export type AppType = ReturnType<typeof createApp>;
