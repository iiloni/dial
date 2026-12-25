import type { VersionInfo } from '@dial/shared';
import { Hono } from 'hono';
import type { AppEnv } from '../context';
import { env } from '../env';
import { requireUser } from '../lib/requireUser';

/** What this server runs, which is also the web app it serves. */
export const updateRoutes = new Hono<AppEnv>().use(requireUser).get('/', (c) => {
  c.header('Cache-Control', 'no-store');
  return c.json({
    version: env.DIAL_VERSION || null,
    channel: env.DIAL_CHANNEL,
  } satisfies VersionInfo);
});
