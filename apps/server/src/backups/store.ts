import { randomUUID } from 'node:crypto';
import { createWriteStream, existsSync } from 'node:fs';
import {
  access,
  constants,
  mkdir,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  statfs,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';
import { type Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
  type BackupItem,
  type BackupKind,
  type BackupOverview,
  backupFileName,
  backupScheduleSchema,
  DEFAULT_BACKUP_SCHEDULE,
  parseBackupFileName,
} from '@dial/shared';
import { z } from 'zod';
import { openArchive, verifyArchive } from './archive';
import { BackupError } from './errors';
import { latestKnownMigration } from './postgres';

/** Where a server's state lives and what its backups are checked against. */
export type BackupConfig = {
  databaseUrl: string;
  backupsDir: string;
  migrationsFolder: string;
  appVersion: string | null;
};

const WORK = '.tmp';
const SCHEDULE = 'schedule.json';
/** What backups and uploads leave free: the disk is often the database's too. */
const SPACE_MARGIN = 64 * 1024 * 1024;
const UPDATE_STATE = 'update.json';
const WORKING_MS = 30_000;
/** Long enough for a machine that is busy or was asleep, and short enough to give up its room. */
const STALE_WORK_MS = 5 * 60_000;

/** The work directories of this process, each with what ends its signs of life. */
const working = new Map<string, () => Promise<void>>();
/** Rewritten while somebody works there, which needs no more than the right to write. */
const MARKER = 'working';

/**
 * A private directory for one operation's intermediate files, inside the backups directory
 * so a finished archive moves into place with a rename. The caller ends it with `removeWorkDir`.
 * Until then a file in it says to other processes that somebody works there (`clearStaleWork`).
 */
export async function workDir(backupsDir: string) {
  const dir = join(backupsDir, WORK, randomUUID());
  await mkdir(dir, { recursive: true, mode: 0o700 });
  let written = Promise.resolve();
  const sign = () => {
    written = writeFile(join(dir, MARKER), '', { mode: 0o600 }).catch(() => {});
  };
  sign();
  const timer = setInterval(sign, WORKING_MS);
  timer.unref();
  working.set(dir, () => {
    clearInterval(timer);
    return written;
  });
  return dir;
}

/** One that cannot be removed now shows no more signs of life, and is cleared away later. */
export async function removeWorkDir(dir: string) {
  await working.get(dir)?.();
  working.delete(dir);
  await rm(dir, { recursive: true, force: true });
}

const suspects = new Map<string, number>();

/**
 * Removes what an interrupted backup, restore or upload left behind. With `twice`, only what
 * showed no sign of life since the last call either: after the machine was asleep, everything
 * looks old until the others have run again.
 */
export async function clearStaleWork(backupsDir: string, { twice = false } = {}) {
  const root = join(backupsDir, WORK);
  for (const name of await readdir(root).catch(() => [])) {
    const dir = join(root, name);
    if (working.has(dir)) continue;
    const seen = await Promise.all(
      [dir, join(dir, MARKER)].map((path) => stat(path).catch(() => null)),
    );
    const at = Math.max(...seen.map((info) => info?.mtimeMs ?? 0));
    if (Date.now() - at <= STALE_WORK_MS) continue;
    if (twice && suspects.get(dir) !== at) {
      suspects.set(dir, at);
      continue;
    }
    suspects.delete(dir);
    await rm(dir, { recursive: true, force: true });
  }
}

/** The path of a backup by name. Names that are not backup file names never reach the disk. */
export function backupPath(backupsDir: string, name: string) {
  if (!parseBackupFileName(name)) throw new BackupError('There is no such backup.');
  return join(backupsDir, name);
}

/** A name for a new backup that no file has yet. */
export async function freeBackupName(backupsDir: string, kind: BackupKind, createdAt: Date) {
  for (let copy = 0; ; copy++) {
    const name = backupFileName(kind, createdAt, copy);
    if (!existsSync(join(backupsDir, name))) return name;
  }
}

const described = new Map<string, { size: number; mtimeMs: number; item: BackupItem }>();

/**
 * What the admin sees of one backup. Its kind and time come from the file name, which is
 * what retention goes by; the rest from its manifest, read once per file.
 */
export async function describeBackup(config: BackupConfig, name: string): Promise<BackupItem> {
  const path = backupPath(config.backupsDir, name);
  const info = await stat(path).catch(() => null);
  if (!info?.isFile()) throw new BackupError('There is no such backup.');
  const cached = described.get(name);
  if (cached && cached.size === info.size && cached.mtimeMs === info.mtimeMs) return cached.item;

  const named = parseBackupFileName(name)!;
  let item: BackupItem;
  try {
    const { manifest } = await openArchive(path);
    const known = await latestKnownMigration(config.migrationsFolder);
    item = {
      name,
      kind: named.kind,
      createdAt: manifest.createdAt,
      size: info.size,
      appVersion: manifest.appVersion,
      users: manifest.database.users,
      brews: manifest.database.brews,
      problem:
        (manifest.database.latestMigration ?? 0) > known
          ? 'Made by a newer version of Dial. Update Dial to restore it.'
          : null,
    };
  } catch (error) {
    if (!(error instanceof BackupError)) throw error;
    item = {
      name,
      kind: named.kind,
      createdAt: named.createdAt.toISOString(),
      size: info.size,
      appVersion: null,
      users: 0,
      brews: 0,
      problem: error.message,
    };
  }
  described.set(name, { size: info.size, mtimeMs: info.mtimeMs, item });
  return item;
}

async function backupNames(backupsDir: string) {
  const names = await readdir(backupsDir).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  return names.filter((name) => parseBackupFileName(name));
}

/** The backups in the directory, newest first. */
export async function listBackups(config: BackupConfig): Promise<BackupItem[]> {
  const names = await backupNames(config.backupsDir);
  for (const name of described.keys()) if (!names.includes(name)) described.delete(name);
  const items: BackupItem[] = [];
  for (const name of names) {
    // A file removed between the listing and the read is simply gone.
    const item = await describeBackup(config, name).catch(() => null);
    if (item) items.push(item);
  }
  return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function deleteBackup(backupsDir: string, name: string) {
  const path = backupPath(backupsDir, name);
  if (!existsSync(path)) throw new BackupError('There is no such backup.');
  await rm(path);
}

/** Without its ending, a second backup made in one second (`…-1`) sorts after the first. */
const sortName = (name: string) => name.replace(/\.zip$/, '');

/**
 * Keeps the newest `keep` backups of one kind and removes the older ones. Other kinds are
 * never touched, so a scheduled backup's retention cannot delete one made by hand.
 */
export async function pruneBackups(backupsDir: string, kind: BackupKind, keep: number) {
  const names = (await backupNames(backupsDir))
    .filter((name) => parseBackupFileName(name)?.kind === kind)
    .sort((a, b) => sortName(b).localeCompare(sortName(a), 'en', { numeric: true }));
  const removed = names.slice(Math.max(0, keep));
  for (const name of removed) await rm(join(backupsDir, name), { force: true });
  return removed;
}

const NO_ROOM = 'There is not enough free space for this backup.';

/** What fits beside the backups with the margin left free, in bytes. */
async function room(backupsDir: string) {
  const space = await statfs(backupsDir);
  return space.bavail * space.bsize - SPACE_MARGIN;
}

/**
 * Refuses what would fill the disk, before it starts. The message gets the space that has to be
 * free, with what always stays free.
 */
export async function requireRoom(
  backupsDir: string,
  bytes: number,
  message: (bytes: number) => string = () => NO_ROOM,
) {
  if (bytes > (await room(backupsDir))) throw new BackupError(message(bytes + SPACE_MARGIN));
}

/** Stops a file that says nothing of its size, or lies, before it fills the disk. */
function atMost(bytes: number) {
  let seen = 0;
  return new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      seen += chunk.byteLength;
      if (seen > bytes) callback(new BackupError(NO_ROOM));
      else callback(null, chunk);
    },
  });
}

/**
 * Takes in an archive from elsewhere (an upload, or a file given to the CLI) once every file
 * in it matches its checksum. `length` is its size, as far as it is known.
 */
export async function importBackup(config: BackupConfig, source: Readable, length = 0) {
  const work = await workDir(config.backupsDir);
  try {
    await requireRoom(config.backupsDir, length);
    const file = join(work, 'import.zip');
    await pipeline(
      source,
      atMost(await room(config.backupsDir)),
      createWriteStream(file, { mode: 0o600 }),
    );
    const { manifest } = await verifyArchive(file);
    const name = await freeBackupName(config.backupsDir, 'upload', new Date(manifest.createdAt));
    await rename(file, join(config.backupsDir, name));
    return name;
  } finally {
    await removeWorkDir(work);
  }
}

/** Whether a directory is a mount of its own: in a container, a volume rather than its layer. */
async function isMountPoint(dir: string) {
  try {
    const target = await realpath(dir);
    const mounts = await readFile('/proc/self/mountinfo', 'utf8');
    return mounts.split('\n').some((line) => {
      const mounted = line.split(' ')[4];
      return mounted && mounted !== '/' && (target === mounted || target.startsWith(`${mounted}/`));
    });
  } catch {
    return true;
  }
}

export async function destinationStatus(
  config: BackupConfig,
): Promise<BackupOverview['destination']> {
  await mkdir(config.backupsDir, { recursive: true, mode: 0o700 }).catch(() => {});
  const space = await statfs(config.backupsDir).catch(() => null);
  const writable = await access(config.backupsDir, constants.W_OK).then(
    () => true,
    () => false,
  );
  return {
    freeBytes: space && writable ? space.bavail * space.bsize : null,
    // Outside a container the directory is as lasting as any other.
    persistent: !existsSync('/.dockerenv') || (await isMountPoint(config.backupsDir)),
  };
}

const scheduleStateSchema = z.object({
  schedule: backupScheduleSchema,
  /** The local date of the last scheduled run, so each day's backup runs once. */
  lastRunDate: z.string().nullable(),
  /** False when none ran on that date, which only says not to start before the next. */
  ran: z.boolean().default(true),
});
export type ScheduleState = z.infer<typeof scheduleStateSchema>;

/**
 * The schedule lives beside the backups rather than in the database, so restoring a backup
 * does not put back the schedule of the day it was made.
 */
export async function readSchedule(backupsDir: string): Promise<ScheduleState> {
  try {
    return scheduleStateSchema.parse(
      JSON.parse(await readFile(join(backupsDir, SCHEDULE), 'utf8')),
    );
  } catch {
    return { schedule: DEFAULT_BACKUP_SCHEDULE, lastRunDate: null, ran: false };
  }
}

export const writeSchedule = (backupsDir: string, state: ScheduleState) =>
  writeState(backupsDir, SCHEDULE, state);

async function writeState(backupsDir: string, file: string, state: unknown) {
  await mkdir(backupsDir, { recursive: true, mode: 0o700 });
  const temporary = join(backupsDir, `.${file}.${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
    await rename(temporary, join(backupsDir, file));
  } finally {
    // A full disk leaves one behind at every try, and a server may start over and over.
    await rm(temporary, { force: true });
  }
}

const updateStateSchema = z.object({
  /** The release that last started, or null when none is known to have (`releaseOf`). */
  version: z.string().nullable(),
  /** Backups begun before the update under way. One that ends, well or not, sets it back. */
  attempts: z.number().int().nonnegative(),
  /** The backup made before the update under way, and what that update is. */
  made: z.object({ name: z.string(), update: z.string() }).nullable(),
  /** When the last update was done. A backup from before then was of the data before it. */
  finishedAt: z.iso.datetime().nullable(),
  /** Why the last update went ahead without a backup. */
  failure: z.object({ at: z.iso.datetime(), reason: z.string() }).nullable(),
});
export type UpdateState = z.infer<typeof updateStateSchema>;

/** What startup has to remember about updates and the backups before them (`beforeUpdate.ts`). */
export async function readUpdateState(backupsDir: string): Promise<UpdateState> {
  try {
    return updateStateSchema.parse(
      JSON.parse(await readFile(join(backupsDir, UPDATE_STATE), 'utf8')),
    );
  } catch {
    return { version: null, attempts: 0, made: null, finishedAt: null, failure: null };
  }
}

export const writeUpdateState = (backupsDir: string, state: UpdateState) =>
  writeState(backupsDir, UPDATE_STATE, state);

/** Any backup made since is what the missing one would have been good for from now on. */
export async function clearUpdateFailure(backupsDir: string) {
  const state = await readUpdateState(backupsDir);
  if (state.failure)
    await writeUpdateState(backupsDir, { ...state, failure: null }).catch(() => {});
}
