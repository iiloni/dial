import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseBackupFileName } from '@dial/shared';
import { BackupError } from './errors';
import { createBackup } from './operations';
import { databaseInfo, hasDialData, latestKnownMigration } from './postgres';
import {
  type BackupConfig,
  destinationStatus,
  listBackups,
  pruneBackups,
  readUpdateState,
  type UpdateState,
  writeUpdateState,
} from './store';

// A host script may back up (`create --kind update`) just before it replaces the server, which
// should not add a second backup of the same data.
const FRESH_MS = 15 * 60 * 1000;
const ATTEMPTS = 3;

/** An image without a release, such as one built from a checkout, is another one than any that has it. */
const releaseOf = (config: BackupConfig) => config.appVersion ?? 'unreleased';

/** The update this start would make, or null when it makes none or there is nothing to lose. */
async function pendingUpdate(config: BackupConfig) {
  if (!(await hasDialData(config.databaseUrl))) return null;
  const { latestMigration } = await databaseInfo(config.databaseUrl);
  const known = await latestKnownMigration(config.migrationsFolder);
  const { version } = await readUpdateState(config.backupsDir);
  const isNewRelease = version !== null && version !== releaseOf(config);
  if ((latestMigration ?? 0) >= known && !isNewRelease) return null;
  return `${latestMigration ?? 0} to ${known}, ${version ?? 'unknown'} to ${releaseOf(config)}`;
}

/** Without these notes the next start makes a backup too many, which is no reason not to start. */
const save = (config: BackupConfig, changes: Partial<UpdateState>) =>
  readUpdateState(config.backupsDir)
    .then((state) => writeUpdateState(config.backupsDir, { ...state, ...changes }))
    .catch(() => {});

/** Whether this data has its backup already, so that a server restarted over and over makes one. */
async function hasBackup(config: BackupConfig, update: string, now: number) {
  const { made, finishedAt } = await readUpdateState(config.backupsDir);
  if (made?.update === update && existsSync(join(config.backupsDir, made.name))) return true;
  const recent = (await listBackups(config)).find(
    ({ kind, problem }) => kind === 'update' && problem === null,
  );
  const madeAt = recent && parseBackupFileName(recent.name)?.createdAt.getTime();
  // One from before the last update was made for that, and this data has changed since.
  if (!madeAt || (finishedAt && madeAt <= Date.parse(finishedAt))) return false;
  if (now - madeAt >= FRESH_MS) return false;
  // It is this update's from here on, so `finishUpdate` knows that there was one.
  await save(config, { made: { name: recent.name, update } });
  return true;
}

/**
 * Backs up the database before a new version first touches it: when migrations are waiting, or
 * when this release is not the one that ran last. It runs at startup, ahead of the migrations, so
 * it covers every way of updating without anyone remembering to. Returns the backup's name, or
 * null when it made none.
 *
 * It never throws. A full disk or a folder it cannot write to would otherwise keep the server down
 * for good, so after a few attempts the update goes ahead and the Backups page says that it had no
 * backup. The attempts are counted on disk too: a server that runs out of memory over the backup
 * is stopped before it can catch anything.
 */
export async function backUpBeforeUpdate(
  config: BackupConfig,
  keep: number,
  { now = Date.now(), retryMs = 5000 } = {},
): Promise<string | null> {
  let update: string | null;
  try {
    update = await pendingUpdate(config);
    if (update === null || (await hasBackup(config, update, now))) return null;
  } catch (error) {
    // Most likely Postgres is not there, and the migrations will say so.
    console.error('Could not tell whether an update needs a backup', error);
    return null;
  }

  if (!(await destinationStatus(config)).persistent) {
    console.warn(
      `${config.backupsDir} is inside the container: this backup is deleted when the container ` +
        'is replaced. Mount a volume there (see docs/backups.md).',
    );
  }
  let reason = 'The server was stopped each time while it was making one.';
  let { attempts } = await readUpdateState(config.backupsDir);
  while (attempts < ATTEMPTS) {
    attempts += 1;
    await save(config, { attempts });
    try {
      const name = await createBackup(config, { kind: 'update' });
      await save(config, { attempts: 0, made: { name, update } });
      await pruneBackups(config.backupsDir, 'update', keep).catch((error: unknown) =>
        console.error('Could not remove older backups', error),
      );
      console.log(`Backed up the database before the update as ${name}`);
      return name;
    } catch (error) {
      console.error('The backup before the update failed', error);
      reason = error instanceof BackupError ? error.message : 'It failed unexpectedly.';
      if (attempts < ATTEMPTS) await sleep(retryMs);
    }
  }
  console.error(`Updating without a backup. ${reason}`);
  await save(config, { attempts: 0, failure: { at: new Date(now).toISOString(), reason } });
  return null;
}

/**
 * Notes that the server has started on this version: from here on its data changes. At every
 * start, since nothing else tells one that migrated from one that did not without a release.
 */
export async function finishUpdate(config: BackupConfig, now = new Date()) {
  const state = await readUpdateState(config.backupsDir);
  const finished = {
    version: releaseOf(config),
    attempts: 0,
    made: null,
    finishedAt: now.toISOString(),
  };
  await writeUpdateState(config.backupsDir, { ...state, ...finished }).catch(() => {});
}
