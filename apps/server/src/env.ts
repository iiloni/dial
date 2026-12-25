import { registrationSchema, releaseChannelSchema } from '@dial/shared';
import { z } from 'zod';
import { isProxyRange } from './lib/clientIp';

const list = (value: string) =>
  value
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z.url(),
  /** Electric, which only this server may reach. The secret is what it asks for. */
  ELECTRIC_URL: z.url(),
  ELECTRIC_SECRET: z.string().min(1),
  BETTER_AUTH_SECRET: z.string().min(32),
  /** The server's public URL. */
  BETTER_AUTH_URL: z.url({ protocol: /^https?$/ }),
  /** Extra origins allowed to call the API, e.g. the Vite dev server. Comma separated. */
  TRUSTED_ORIGINS: z.string().default('').transform(list),
  /**
   * Whether anyone who reaches the server may make an account. The first account, the
   * admin's, can always be made; while `closed`, every one after it needs an admin's invite.
   */
  REGISTRATION: registrationSchema.default('closed'),
  /**
   * Addresses or CIDR ranges of the reverse proxies in front of the server. Only a
   * connection from one of them has its X-Forwarded-For believed. Comma separated.
   */
  TRUSTED_PROXIES: z
    .string()
    .default('')
    .transform(list)
    .refine((entries) => entries.every(isProxyRange), 'Use IP addresses or CIDR ranges'),
  /** Better Auth rate limiting (on in production). Disable only for automated tests. */
  AUTH_RATE_LIMIT: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
  /** Directory containing the built web app. Served when set. */
  WEB_DIST_DIR: z.string().optional(),
  /** The release this image was built from, which backups and /api/updates report. Unset in development. */
  DIAL_VERSION: z.string().optional(),
  DIAL_CHANNEL: releaseChannelSchema.default('dev'),
  /** Where server backups and their schedule live (docs/backups.md). */
  DIAL_BACKUPS_DIR: z.string().default('/data/backups'),
  /** Whether startup backs up the database before migrations or a new release touch it. */
  DIAL_UPDATE_BACKUPS: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
  DIAL_UPDATE_BACKUPS_KEPT: z.coerce.number().int().min(1).default(10),
});

export const env = envSchema.parse(process.env);

/** Origins used by the Capacitor Android WebView. */
export const NATIVE_APP_ORIGINS = ['https://localhost', 'capacitor://localhost'];
