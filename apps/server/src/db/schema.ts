import type { CaffeinePreset, UserSettings } from '@dial/shared';
import { DEFAULT_USER_SETTINGS } from '@dial/shared';
import { type SQL, sql } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

/**
 * The `updatedAt` of a synced table. Every update, an upsert's included, moves it by a
 * millisecond or more, whatever the clock says: Electric can keep back an update that changes
 * nothing, and the device waits for the txid it was answered. Devices read milliseconds.
 */
const syncedUpdatedAt = (table: string) =>
  timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(
      (): SQL =>
        sql`greatest(clock_timestamp(), ${sql.identifier(table)}.updated_at + interval '1 millisecond')`,
    );

// Better Auth tables. Field names must match what Better Auth expects.

export const user = pgTable('user', {
  id: text().primaryKey(),
  name: text().notNull(),
  email: text().notNull().unique(),
  emailVerified: boolean().notNull().default(false),
  image: text(),
  role: text().notNull().default('user'),
  lastLoginAt: timestamp({ withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const session = pgTable(
  'session',
  {
    id: text().primaryKey(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    token: text().notNull().unique(),
    ipAddress: text(),
    userAgent: text(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index().on(table.userId)],
);

export const account = pgTable(
  'account',
  {
    id: text().primaryKey(),
    accountId: text().notNull(),
    providerId: text().notNull(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accessToken: text(),
    refreshToken: text(),
    idToken: text(),
    accessTokenExpiresAt: timestamp({ withTimezone: true }),
    refreshTokenExpiresAt: timestamp({ withTimezone: true }),
    scope: text(),
    password: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index().on(table.userId)],
);

export const verification = pgTable(
  'verification',
  {
    id: text().primaryKey(),
    identifier: text().notNull(),
    value: text().notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index().on(table.identifier)],
);

// Invite hashes and their claim history are server-only (Throw's ADR 0018).
export const invites = pgTable(
  'invites',
  {
    id: uuid().primaryKey().defaultRandom(),
    tokenHash: text().notNull().unique(),
    label: text().notNull().default(''),
    createdBy: text()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    usedAt: timestamp({ withTimezone: true }),
    usedBy: text().references(() => user.id, { onDelete: 'set null' }),
  },
  (table) => [index().on(table.createdBy), index().on(table.usedBy)],
);

// App tables. Rows belong to a bar, and a user reaches them through membership, never
// through a user id of their own (ADR 0002).

export const bars = pgTable('bars', {
  id: uuid().primaryKey(),
  /** IANA name: the zone its days are in. */
  timeZone: text().notNull(),
  createdAt: createdAt(),
  updatedAt: syncedUpdatedAt('bars'),
});

export const barMembers = pgTable(
  'bar_members',
  {
    barId: uuid()
      .notNull()
      .references(() => bars.id, { onDelete: 'cascade' }),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (table) => [primaryKey({ columns: [table.barId, table.userId] }), index().on(table.userId)],
);

// A user's own, whichever bar they are in.

export const userSettings = pgTable('user_settings', {
  userId: text()
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  /** Null until the user has chosen. */
  mode: text().$type<NonNullable<UserSettings['mode']>>(),
  tempUnit: text()
    .$type<UserSettings['tempUnit']>()
    .notNull()
    .default(DEFAULT_USER_SETTINGS.tempUnit),
  currency: text().notNull().default(DEFAULT_USER_SETTINGS.currency),
  caffeineDailyLimitMg: integer().notNull().default(DEFAULT_USER_SETTINGS.caffeineDailyLimitMg),
  caffeineHalfLifeHours: doublePrecision()
    .notNull()
    .default(DEFAULT_USER_SETTINGS.caffeineHalfLifeHours),
  bedtime: text().notNull().default(DEFAULT_USER_SETTINGS.bedtime),
  bedtimeCutoffMg: integer().notNull().default(DEFAULT_USER_SETTINGS.bedtimeCutoffMg),
  /** Null uses the app's own list. */
  caffeinePresets: jsonb().$type<CaffeinePreset[]>(),
  sound: boolean().notNull().default(DEFAULT_USER_SETTINGS.sound),
  createdAt: createdAt(),
  updatedAt: syncedUpdatedAt('user_settings'),
});
