import { access, constants, mkdir, rename } from 'node:fs/promises';
import { join } from 'node:path';
import type { BackupKind } from '@dial/shared';
import { DATABASE, extractFile, type Manifest, verifyArchive, writeArchive } from './archive';
import { BackupError, RolledBackError } from './errors';
import {
  databaseInfo,
  dropLeftScratch,
  dumpDatabase,
  hasDialData,
  latestKnownMigration,
  restoreDatabase,
  rowsAsText,
} from './postgres';
import {
  type BackupConfig,
  clearStaleWork,
  clearUpdateFailure,
  deleteBackup,
  freeBackupName,
  pruneBackups,
  removeWorkDir,
  requireRoom,
  workDir,
} from './store';

// The database of a moment ago is kept before each restore; these are for undoing one.
const SAFETY_BACKUPS_KEPT = 3;

type CreateOptions = {
  kind: Exclude<BackupKind, 'upload'>;
};

/**
 * Backs up the server while it runs. pg_dump reads one consistent database snapshot.
 */
export async function createBackup(config: BackupConfig, options: CreateOptions) {
  // Said plainly up front: a bind mount owned by another user is the usual way this fails.
  await mkdir(config.backupsDir, { recursive: true, mode: 0o700 }).catch(() => {});
  await access(config.backupsDir, constants.W_OK).catch(() => {
    throw new BackupError(
      `The server cannot write to its backups directory, ${config.backupsDir}. ` +
        'Make it writable by the user the server runs as (UID 1000 in the Docker image).',
    );
  });
  await clearStaleWork(config.backupsDir);
  const work = await workDir(config.backupsDir);
  try {
    const database = await databaseInfo(config.databaseUrl);
    // The dump and the archive made from it, both compressed, fit in the database's own size.
    await requireRoom(config.backupsDir, database.size);

    const dumpFile = join(work, DATABASE);
    await dumpDatabase(config.databaseUrl, dumpFile);
    const createdAt = new Date();
    const archive = join(work, 'archive.zip');
    await writeArchive(archive, {
      kind: options.kind,
      createdAt,
      appVersion: config.appVersion,
      database,
      dumpFile,
    });
    const name = await freeBackupName(config.backupsDir, options.kind, createdAt);
    await rename(archive, join(config.backupsDir, name));
    // A restore's own may not stay.
    if (options.kind !== 'pre-restore') await clearUpdateFailure(config.backupsDir);
    return name;
  } finally {
    await removeWorkDir(work);
  }
}

export type RestoreOutcome = {
  manifest: Manifest;
  /** The database as it was just before, or null on a server that had no accounts. */
  safetyBackup: string | null;
};

/**
 * Puts the server back to a verified backup, or fails and leaves it as it was. Nothing may write
 * to the database meanwhile: the server refuses requests during a restore, and the CLI runs with
 * it stopped.
 */
export async function restoreBackup(config: BackupConfig, path: string): Promise<RestoreOutcome> {
  const archive = await verifyArchive(path);
  const { manifest } = archive;
  const known = await latestKnownMigration(config.migrationsFolder);
  if ((manifest.database.latestMigration ?? 0) > known) {
    throw new BackupError(
      'This backup was made by a newer version of Dial. Update Dial, then restore it.',
    );
  }

  let hasAccounts = false;
  let migrated = false;
  let liveSize = 0;
  if (await hasDialData(config.databaseUrl)) {
    // A restore fills the tables that are there. Under a database a newer Dial has
    // migrated, that would leave this version's rows in that version's schema, with its
    // data migrations never applied to them.
    const { latestMigration, users, size } = await databaseInfo(config.databaseUrl);
    if ((latestMigration ?? 0) > known) {
      throw new BackupError(
        'This server’s database was migrated by a newer version of Dial than the one ' +
          'running. Restore with that version, or start this one on an empty database first ' +
          '(see “Going back to an older version” in docs/deployment.md).',
      );
    }
    hasAccounts = users > 0;
    migrated = latestMigration === known;
    liveSize = size;
  }

  // What a killed restore left, whole copies of the database, would take the room this one needs.
  await clearStaleWork(config.backupsDir).catch((error: unknown) =>
    console.error('Could not remove what an interrupted restore left', error),
  );
  await dropLeftScratch(config.databaseUrl).catch((error: unknown) =>
    console.error('Could not remove what an interrupted restore left', error),
  );
  // The disk is often the database's too, and a Postgres without room stops. The backup's data is
  // there three times at most: in the scratch database, as text, and in the tables, whose old rows
  // stay until the end. Postgres's log of it all, which it keeps for Electric until the end, and
  // what Electric's slot sets aside take as much again. The safety backup comes on top. Text that
  // repeats itself is compressed in all of these but the one written out as text.
  const dumpSize = manifest.files[DATABASE]!.size;
  const { size } = manifest.database;
  // So the rows are counted before anything is written: a restore without room leaves the disk as it
  // is, and says the first time how much it takes in all.
  const text = await rowsAsText(config.databaseUrl, await archive.entries.get(DATABASE)!.open());
  await requireRoom(
    config.backupsDir,
    dumpSize + 5 * size + Math.max(size, text) + liveSize,
    (bytes) =>
      `Restoring needs about ${Math.ceil(bytes / 1024 / 1024)} MB of free space for a while, and the server has less.`,
  );

  let safetyBackup: string | null = null;
  const work = await workDir(config.backupsDir);
  try {
    const dumpFile = join(work, DATABASE);
    await extractFile(archive, DATABASE, dumpFile);
    await restoreDatabase(config.databaseUrl, dumpFile, {
      workDir: work,
      migrationsFolder: config.migrationsFolder,
      migrated,
      // Only once the backup has proved good: one that fails must not push out the copies from
      // before the restores that worked.
      beforeReplace: async () => {
        if (hasAccounts) safetyBackup = await createBackup(config, { kind: 'pre-restore' });
      },
    });
  } catch (error) {
    // That copy is of what is still there, and would count against those from earlier restores.
    // One of a database that was then migrated is the only one from before.
    if (safetyBackup && migrated && error instanceof RolledBackError) {
      await deleteBackup(config.backupsDir, safetyBackup).catch(() => {});
    } else if (safetyBackup) await clearUpdateFailure(config.backupsDir);
    throw error;
  } finally {
    await removeWorkDir(work);
  }
  if (safetyBackup) await clearUpdateFailure(config.backupsDir);
  // The data is in. An old copy that cannot be removed does not make that a failure.
  await pruneBackups(config.backupsDir, 'pre-restore', SAFETY_BACKUPS_KEPT).catch(
    (error: unknown) => console.error('Could not remove older backups', error),
  );
  return { manifest, safetyBackup };
}
