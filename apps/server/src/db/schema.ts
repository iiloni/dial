import type {
  Bag,
  Brewer,
  BrewLog,
  BurrZeroEvent,
  CaffeineEntry,
  CaffeinePreset,
  Coffee,
  Grinder,
  UserSettings,
} from '@dial/shared';
import { DEFAULT_USER_SETTINGS } from '@dial/shared';
import { type SQL, sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  doublePrecision,
  foreignKey,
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

// Gear and the cellar. Devices make the ids, so a row is keyed by its bar as well, and refers to
// another by both: an id of another bar is one that does not exist.

const barId = () => uuid().notNull();
const ownBarId = () => barId().references(() => bars.id, { onDelete: 'cascade' });
const instant = () => timestamp({ withTimezone: true });

export const grinders = pgTable(
  'grinders',
  {
    barId: ownBarId(),
    id: uuid().notNull(),
    name: text().notNull(),
    brand: text(),
    model: text(),
    burrNote: text(),
    // The four are one field: they are written together.
    scaleMin: doublePrecision().notNull(),
    scaleMax: doublePrecision().notNull(),
    scaleStep: doublePrecision().notNull(),
    scaleDirection: text().$type<Grinder['scaleDirection']>().notNull(),
    defaultSlowFed: boolean().notNull(),
    /** At most one of a bar's (routes/grinders.ts). */
    isDefault: boolean().notNull(),
    archivedAt: instant(),
    createdAt: createdAt(),
    updatedAt: syncedUpdatedAt('grinders'),
  },
  (table) => [primaryKey({ columns: [table.barId, table.id] })],
);

/** The Burr & Zero Log. */
export const burrZeroEvents = pgTable(
  'burr_zero_events',
  {
    barId: barId(),
    id: uuid().notNull(),
    grinderId: uuid().notNull(),
    eventType: text().$type<BurrZeroEvent['eventType']>().notNull(),
    occurredAt: instant().notNull(),
    zeroOffsetDelta: doublePrecision(),
    burrLabel: text(),
    note: text(),
    createdAt: createdAt(),
    updatedAt: syncedUpdatedAt('burr_zero_events'),
  },
  (table) => [
    primaryKey({ columns: [table.barId, table.id] }),
    foreignKey({
      columns: [table.barId, table.grinderId],
      foreignColumns: [grinders.barId, grinders.id],
    }).onDelete('cascade'),
    index().on(table.barId, table.grinderId),
    // The fields of its type, and none of the other's.
    check(
      'burr_zero_events_type_fields',
      sql`CASE event_type
        WHEN 'swap_burrs' THEN zero_offset_delta IS NULL
        WHEN 'adjust_zero' THEN burr_label IS NULL
        ELSE false
      END`,
    ),
  ],
);

export const brewers = pgTable(
  'brewers',
  {
    barId: ownBarId(),
    id: uuid().notNull(),
    name: text().notNull(),
    /** Fixed: it decides what the brewer's past brews mean. */
    archetype: text().$type<Brewer['archetype']>().notNull(),
    defaultBasketGrams: doublePrecision(),
    defaultWaterTempC: doublePrecision(),
    defaultTargetRatio: doublePrecision(),
    extractionFactorOverride: doublePrecision(),
    /** At most one of a bar's for each archetype (routes/brewers.ts). */
    isDefaultForArchetype: boolean().notNull(),
    archivedAt: instant(),
    createdAt: createdAt(),
    updatedAt: syncedUpdatedAt('brewers'),
  },
  (table) => [primaryKey({ columns: [table.barId, table.id] })],
);

export const coffees = pgTable(
  'coffees',
  {
    barId: ownBarId(),
    id: uuid().notNull(),
    name: text().notNull(),
    roaster: text(),
    origins: jsonb().$type<string[]>().notNull(),
    varietals: jsonb().$type<string[]>().notNull(),
    process: text().$type<NonNullable<Coffee['process']>>(),
    processNote: text(),
    roastLevel: text().$type<NonNullable<Coffee['roastLevel']>>(),
    /** With `customCaffeineFraction`, one field. */
    caffeineClass: text().$type<Coffee['caffeineClass']>().notNull(),
    customCaffeineFraction: doublePrecision(),
    tastingNotes: jsonb().$type<string[]>().notNull(),
    // One field.
    peakStartDays: integer(),
    peakEndDays: integer(),
    notes: text(),
    archivedAt: instant(),
    createdAt: createdAt(),
    updatedAt: syncedUpdatedAt('coffees'),
  },
  (table) => [
    primaryKey({ columns: [table.barId, table.id] }),
    check(
      'coffees_caffeine_class',
      sql`(${table.caffeineClass} = 'custom') = (${table.customCaffeineFraction} IS NOT NULL)`,
    ),
  ],
);

/**
 * A bag of a coffee. Its weight and that of its portions move together, under a lock on this row
 * (lib/cellar.ts).
 */
export const bags = pgTable(
  'bags',
  {
    barId: ownBarId(),
    id: uuid().notNull(),
    coffeeId: uuid().notNull(),
    roastDate: date(),
    purchaseDate: date(),
    openedDate: date(),
    initialWeightGrams: doublePrecision().notNull(),
    /** Only what is on the counter. */
    remainingWeightGrams: doublePrecision().notNull(),
    /** With `currency`, one field. */
    priceCents: integer(),
    currency: text().notNull(),
    /** Always what `bagStatus` makes of the rest. */
    status: text().$type<Bag['status']>().notNull(),
    finishedAt: instant(),
    notes: text(),
    createdAt: createdAt(),
    updatedAt: syncedUpdatedAt('bags'),
  },
  (table) => [
    primaryKey({ columns: [table.barId, table.id] }),
    // No cascade: a coffee with bags is not deleted.
    foreignKey({
      columns: [table.barId, table.coffeeId],
      foreignColumns: [coffees.barId, coffees.id],
    }),
    index().on(table.barId, table.coffeeId),
    check('bags_weight', sql`${table.remainingWeightGrams} >= 0`),
  ],
);

/** Frozen portions of a bag. */
export const freezeIntervals = pgTable(
  'freeze_intervals',
  {
    barId: barId(),
    id: uuid().notNull(),
    bagId: uuid().notNull(),
    // One field.
    frozenAt: instant().notNull(),
    thawedAt: instant(),
    weightGrams: doublePrecision().notNull(),
    /** Null while it is frozen. */
    thawShare: doublePrecision(),
    note: text(),
    createdAt: createdAt(),
    updatedAt: syncedUpdatedAt('freeze_intervals'),
  },
  (table) => [
    primaryKey({ columns: [table.barId, table.id] }),
    foreignKey({
      columns: [table.barId, table.bagId],
      foreignColumns: [bags.barId, bags.id],
    }).onDelete('cascade'),
    index().on(table.barId, table.bagId),
    check('freeze_intervals_weight', sql`${table.weightGrams} >= 0`),
    check(
      'freeze_intervals_thaw',
      sql`(${table.thawedAt} IS NULL) = (${table.thawShare} IS NULL)
        AND (${table.thawedAt} IS NULL OR ${table.thawedAt} >= ${table.frozenAt})`,
    ),
  ],
);

/**
 * A brew. It takes weight from a bag, and has a caffeine entry of the user who logged it
 * (lib/brews.ts). Deleting one keeps the row.
 */
export const brewLogs = pgTable(
  'brew_logs',
  {
    barId: ownBarId(),
    id: uuid().notNull(),
    loggedBy: text().references(() => user.id, { onDelete: 'set null' }),
    brewedAt: instant().notNull(),
    bagId: uuid().notNull(),
    /** The bag's. */
    coffeeId: uuid().notNull(),
    grinderId: uuid(),
    brewerId: uuid().notNull(),
    /** The brewer's. */
    archetype: text().$type<BrewLog['archetype']>().notNull(),
    previousBrewId: uuid(),
    // One field.
    groundFrozen: boolean().notNull(),
    freezeIntervalId: uuid(),
    /** What it really took from the bag or portion. */
    deductedGrams: doublePrecision().notNull(),
    temperatureMode: text().$type<BrewLog['temperatureMode']>().notNull(),
    // One field.
    drinkStyle: text().$type<BrewLog['drinkStyle']>().notNull(),
    drinkStyleCustom: text(),
    doseGrams: doublePrecision().notNull(),
    grindSetting: doublePrecision(),
    slowFed: boolean().notNull(),
    waterTempC: doublePrecision(),
    yieldGrams: doublePrecision(),
    waterWeightGrams: doublePrecision(),
    iceWeightGrams: doublePrecision(),
    dilutionWaterGrams: doublePrecision(),
    preInfusionSeconds: doublePrecision(),
    brewTimeSeconds: doublePrecision(),
    steepTimeSeconds: doublePrecision(),
    pressureNote: text(),
    extractionParams: jsonb().$type<NonNullable<BrewLog['extractionParams']>>(),
    tasteBucket: text().$type<NonNullable<BrewLog['tasteBucket']>>(),
    rating: integer(),
    notes: text(),
    guidedStep: integer().$type<NonNullable<BrewLog['guidedStep']>>(),
    guidedRecommendation: jsonb().$type<NonNullable<BrewLog['guidedRecommendation']>>(),
    guidedAccepted: boolean(),
    // Only a write to the brew itself sets these.
    snapshotCoffeeName: text().notNull(),
    snapshotRoaster: text(),
    snapshotGrinderName: text(),
    snapshotBrewerName: text().notNull(),
    snapshotEffectiveAgeDays: doublePrecision(),
    snapshotDaysSinceOpened: integer(),
    /** Whole, and not an integer: a high price over a tiny bag passes the largest one. */
    snapshotCostCents: doublePrecision(),
    snapshotEstimatedCaffeineMg: integer().notNull(),
    deletedAt: instant(),
    createdAt: createdAt(),
    updatedAt: syncedUpdatedAt('brew_logs'),
  },
  (table) => [
    primaryKey({ columns: [table.barId, table.id] }),
    // None cascades: what a brew refers to is only deleted once nothing does (lib/brewRefs.ts).
    foreignKey({
      columns: [table.barId, table.bagId],
      foreignColumns: [bags.barId, bags.id],
    }),
    foreignKey({
      columns: [table.barId, table.coffeeId],
      foreignColumns: [coffees.barId, coffees.id],
    }),
    foreignKey({
      columns: [table.barId, table.grinderId],
      foreignColumns: [grinders.barId, grinders.id],
    }),
    foreignKey({
      columns: [table.barId, table.brewerId],
      foreignColumns: [brewers.barId, brewers.id],
    }),
    foreignKey({
      // Its own name would be longer than Postgres keeps.
      name: 'brew_logs_freeze_interval_id_fk',
      columns: [table.barId, table.freezeIntervalId],
      foreignColumns: [freezeIntervals.barId, freezeIntervals.id],
    }),
    foreignKey({
      columns: [table.barId, table.previousBrewId],
      foreignColumns: [table.barId, table.id],
    }),
    index().on(table.barId, table.bagId),
    index().on(table.barId, table.coffeeId),
    index().on(table.barId, table.grinderId),
    index().on(table.barId, table.brewerId),
    index().on(table.barId, table.freezeIntervalId),
    index().on(table.barId, table.previousBrewId),
    index().on(table.loggedBy),
    check(
      'brew_logs_deducted',
      sql`${table.deductedGrams} >= 0
        AND (${table.deletedAt} IS NULL OR ${table.deductedGrams} = 0)`,
    ),
    check('brew_logs_frozen', sql`${table.freezeIntervalId} IS NULL OR ${table.groundFrozen}`),
    check(
      'brew_logs_drink_style',
      sql`${table.drinkStyleCustom} IS NULL OR ${table.drinkStyle} = 'custom'`,
    ),
  ],
);

/**
 * What a user drank: a brew they logged, or something from outside. It is theirs alone, also in a
 * bar with other members: every read filters on `userId`.
 */
export const caffeineEntries = pgTable(
  'caffeine_entries',
  {
    barId: ownBarId(),
    /** A brew's own id, for its entry. */
    id: uuid().notNull(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    source: text().$type<CaffeineEntry['source']>().notNull(),
    brewLogId: uuid(),
    consumedAt: instant().notNull(),
    label: text().notNull(),
    /** Of one serving. */
    caffeineMg: integer().notNull(),
    servings: doublePrecision().notNull(),
    deletedAt: instant(),
    createdAt: createdAt(),
    updatedAt: syncedUpdatedAt('caffeine_entries'),
  },
  (table) => [
    primaryKey({ columns: [table.barId, table.id] }),
    foreignKey({
      columns: [table.barId, table.brewLogId],
      foreignColumns: [brewLogs.barId, brewLogs.id],
    }).onDelete('cascade'),
    index().on(table.barId, table.brewLogId),
    index().on(table.userId),
    check(
      'caffeine_entries_brew',
      sql`CASE ${table.source}
        WHEN 'brew' THEN ${table.brewLogId} IS NOT NULL AND ${table.brewLogId} = ${table.id}
        ELSE ${table.brewLogId} IS NULL
      END`,
    ),
  ],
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
