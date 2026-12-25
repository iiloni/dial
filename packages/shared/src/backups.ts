import { z } from 'zod';
import { timeZoneSchema } from './bars';
import { dayNumber, instantAt, localDate } from './engine/days';
import { timeOfDaySchema } from './userSettings';

/** How a server backup came to be. `upload` is one an admin brought from elsewhere. */
export const backupKindSchema = z.enum(['manual', 'scheduled', 'update', 'pre-restore', 'upload']);
export type BackupKind = z.infer<typeof backupKindSchema>;

const NAME =
  /^dial-backup-(\d{4})-(\d{2})-(\d{2})_(\d{2})-(\d{2})-(\d{2})-([a-z-]+?)(?:-(\d+))?\.zip$/;

const pad = (value: number) => String(value).padStart(2, '0');

/**
 * A backup's file name: its time in UTC and its kind, so backups sort by age and can be
 * pruned by kind without opening them. `copy` tells apart two made in the same second.
 */
export function backupFileName(kind: BackupKind, createdAt: Date, copy = 0) {
  const date = `${createdAt.getUTCFullYear()}-${pad(createdAt.getUTCMonth() + 1)}-${pad(createdAt.getUTCDate())}`;
  const time = `${pad(createdAt.getUTCHours())}-${pad(createdAt.getUTCMinutes())}-${pad(createdAt.getUTCSeconds())}`;
  return `dial-backup-${date}_${time}-${kind}${copy > 0 ? `-${copy}` : ''}.zip`;
}

export function parseBackupFileName(name: string): { kind: BackupKind; createdAt: Date } | null {
  const match = NAME.exec(name);
  if (!match) return null;
  const kind = backupKindSchema.safeParse(match[7]);
  const [year, month, day, hour, minute, second] = match.slice(1, 7).map(Number) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const createdAt = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  return kind.success && !Number.isNaN(createdAt.getTime()) ? { kind: kind.data, createdAt } : null;
}

export const backupItemSchema = z.object({
  name: z.string(),
  kind: backupKindSchema,
  createdAt: z.iso.datetime(),
  size: z.number().int().nonnegative(),
  /** The release that made it, when it came from a released image. */
  appVersion: z.string().nullable(),
  users: z.number().int().nonnegative(),
  brews: z.number().int().nonnegative(),
  /** Why this server cannot restore it, or null when it can. */
  problem: z.string().nullable(),
});
export type BackupItem = z.infer<typeof backupItemSchema>;

const MINUTE_MS = 60_000;
const DAY_MS = 1440 * MINUTE_MS;
const UNITS = [
  ['day', 1440],
  ['hour', 60],
  ['minute', 1],
] as const;

/** How old a backup is, in words: "3 days ago". */
export function backupAge(createdAt: string, now: Date) {
  const minutes = Math.floor((now.getTime() - Date.parse(createdAt)) / MINUTE_MS);
  for (const [unit, size] of UNITS) {
    const amount = Math.floor(minutes / size);
    if (amount >= 1) return `${amount} ${unit}${amount === 1 ? '' : 's'} ago`;
  }
  return 'less than a minute ago';
}

export const backupScheduleSchema = z.object({
  enabled: z.boolean(),
  /** Local time of day in `timeZone`, as HH:MM. */
  time: timeOfDaySchema,
  timeZone: timeZoneSchema,
  /** How many scheduled backups to keep. Other kinds are not counted or removed. */
  keep: z.number().int().min(1).max(365),
});
export type BackupSchedule = z.infer<typeof backupScheduleSchema>;

export const DEFAULT_BACKUP_SCHEDULE: BackupSchedule = {
  enabled: false,
  time: '03:00',
  timeZone: 'UTC',
  keep: 7,
};

/**
 * The local date of `now` in the schedule's zone, and whether the schedule's time has come on
 * it. A time the clocks skip that day is the moment they jump.
 */
export function backupDay(schedule: Pick<BackupSchedule, 'time' | 'timeZone'>, now: Date) {
  const date = localDate(now, schedule.timeZone);
  const [hours = 0, minutes = 0] = schedule.time.split(':').map(Number);
  const due = dayNumber(date) + (hours * 60 + minutes) / 1440;
  const reached = now.getTime() >= instantAt(due, schedule.timeZone);
  return { date, reached };
}

/** The newest local date whose scheduled time has come: today's, or before that yesterday's. */
export function latestBackupDay(schedule: Pick<BackupSchedule, 'time' | 'timeZone'>, now: Date) {
  const { date, reached } = backupDay(schedule, now);
  return reached ? date : new Date(Date.parse(date) - DAY_MS).toISOString().slice(0, 10);
}

/**
 * The local date a scheduled backup is due for at `now`, or null when the newest one has run.
 * Comparing dates rather than instants also catches up after downtime: a server that was off at
 * the scheduled time runs the backup when it starts, also when that is after midnight.
 */
export function backupDueDate(
  schedule: BackupSchedule,
  lastRunDate: string | null,
  now: Date,
): string | null {
  if (!schedule.enabled) return null;
  const { date, reached } = backupDay(schedule, now);
  // Without a last run, or with one that a wrong clock put in the future, no day was missed.
  if (lastRunDate === null || lastRunDate > date) return reached ? date : null;
  const latest = latestBackupDay(schedule, now);
  return lastRunDate < latest ? latest : null;
}

export const backupOverviewSchema = z.object({
  backups: z.array(backupItemSchema),
  /** What is on the server now, which a restore replaces. */
  current: z.object({
    users: z.number().int().nonnegative(),
    brews: z.number().int().nonnegative(),
  }),
  destination: z.object({
    freeBytes: z.number().nonnegative().nullable(),
    /** False inside a container with no volume mounted for backups: they die with it. */
    persistent: z.boolean(),
  }),
  schedule: backupScheduleSchema,
  /** Why the last update went ahead without a backup, until there is a newer one. */
  updateFailure: z.object({ at: z.iso.datetime(), reason: z.string() }).nullable(),
  running: z
    .object({ kind: z.enum(['backup', 'restore']), startedAt: z.iso.datetime() })
    .nullable(),
  /** The last backup this server process made or failed to make. */
  lastBackup: z
    .object({
      finishedAt: z.iso.datetime(),
      name: z.string().nullable(),
      error: z.string().nullable(),
    })
    .nullable(),
  lastRestore: z
    .object({
      finishedAt: z.iso.datetime(),
      name: z.string(),
      error: z.string().nullable(),
      /** The backup of the database as it was just before, to undo the restore with. */
      safetyBackup: z.string().nullable(),
    })
    .nullable(),
});
export type BackupOverview = z.infer<typeof backupOverviewSchema>;

export const createBackupSchema = z.object({});
export type CreateBackup = z.infer<typeof createBackupSchema>;

/** A short-lived ticket that lets a plain link download a backup without a bearer token. */
export const backupAccessSchema = z.object({ access: z.string() });
export type BackupAccess = z.infer<typeof backupAccessSchema>;

/**
 * The server's answer to a backup or a restore it started in the background. It runs one at a
 * time, so the backup started is the first made after `startedAt`.
 */
export const backupStartedSchema = z.object({
  started: z.literal(true),
  startedAt: z.iso.datetime(),
});
export type BackupStarted = z.infer<typeof backupStartedSchema>;
