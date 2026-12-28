import type { BackupItem } from '@dial/shared';
import { DEFAULT_BACKUP_SCHEDULE } from '@dial/shared';
import postgres from 'postgres';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import { BackupError } from './errors';
import { createBackup, type RestoreOutcome, restoreBackup } from './operations';
import { dropLeftScratch } from './postgres';
import {
  backupOverview,
  isBusy,
  runBackup,
  runDueBackup,
  runRestore,
  saveSchedule,
  startBackupSchedule,
} from './service';
import {
  clearStaleWork,
  destinationStatus,
  listBackups,
  pruneBackups,
  readSchedule,
  type ScheduleState,
  writeSchedule,
} from './store';

vi.mock('../db/client', () => ({ db: { $count: vi.fn(async () => 0) } }));
vi.mock('./postgres', () => ({ dropLeftScratch: vi.fn(async () => {}) }));
vi.mock('./operations', () => ({ createBackup: vi.fn(), restoreBackup: vi.fn() }));
vi.mock('./store', async (actual) => ({
  ...(await actual<typeof import('./store')>()),
  listBackups: vi.fn(),
  destinationStatus: vi.fn(),
  readSchedule: vi.fn(async () => ({
    schedule: DEFAULT_BACKUP_SCHEDULE,
    lastRunDate: null,
    ran: false,
  })),
  writeSchedule: vi.fn(async () => {}),
  clearStaleWork: vi.fn(async () => {}),
  pruneBackups: vi.fn(async () => {}),
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const item = (name: string): BackupItem => ({
  name,
  kind: 'manual',
  createdAt: '2026-10-01T03:04:05.000Z',
  size: 1,
  appVersion: null,
  users: 1,
  brews: 0,
  problem: null,
});

const destination = { freeBytes: 1, persistent: true };

beforeEach(() => {
  vi.mocked(destinationStatus).mockResolvedValue(destination);
});

describe('backupOverview', () => {
  it('still says a backup is running when it finishes while the disk is read', async () => {
    const archive = deferred<string>();
    vi.mocked(createBackup).mockReturnValueOnce(archive.promise);
    const backup = runBackup('manual');

    // The listing is read before the archive is in place, and the backup ends meanwhile.
    const listing = deferred<BackupItem[]>();
    vi.mocked(listBackups).mockReturnValueOnce(listing.promise);
    const polled = backupOverview();
    archive.resolve('dial-backup-2026-10-01_03-04-05-manual.zip');
    await backup;
    expect(isBusy()).toBe(false);
    listing.resolve([]);

    const torn = await polled;
    expect(torn.backups).toEqual([]);
    expect(torn.running).toMatchObject({ kind: 'backup' });
    expect(torn.lastBackup).toBeNull();

    // The next poll sees it done, with its archive listed.
    vi.mocked(listBackups).mockResolvedValueOnce([
      item('dial-backup-2026-10-01_03-04-05-manual.zip'),
    ]);
    const done = await backupOverview();
    expect(done.running).toBeNull();
    expect(done.lastBackup).toMatchObject({
      name: 'dial-backup-2026-10-01_03-04-05-manual.zip',
      error: null,
    });
    expect(done.backups.map(({ name }) => name)).toEqual([done.lastBackup!.name]);
  });

  it('still says a restore is running when it finishes while the disk is read', async () => {
    const outcome = deferred<RestoreOutcome>();
    vi.mocked(restoreBackup).mockReturnValueOnce(outcome.promise);
    const restore = runRestore('dial-backup-2026-10-01_03-04-05-manual.zip', null);

    const place = deferred<typeof destination>();
    vi.mocked(listBackups).mockResolvedValueOnce([]);
    vi.mocked(destinationStatus).mockReturnValueOnce(place.promise);
    const polled = backupOverview();
    outcome.resolve({
      manifest: {} as RestoreOutcome['manifest'],
      safetyBackup: 'dial-backup-2026-10-02_03-04-05-pre-restore.zip',
    });
    await restore;
    expect(isBusy()).toBe(false);
    place.resolve(destination);

    const torn = await polled;
    expect(torn.running).toMatchObject({ kind: 'restore' });
    expect(torn.lastRestore).toBeNull();
  });
});

describe('the daily schedule', () => {
  const schedule = { enabled: true, time: '23:30', timeZone: 'UTC', keep: 7 };

  it('starts the next time its time comes, and never twice in a day', async () => {
    const saved = async (
      before: Partial<typeof schedule>,
      lastRunDate: string | null,
      at: string,
      ran = true,
    ) => {
      vi.mocked(readSchedule).mockResolvedValueOnce({
        schedule: { ...schedule, ...before },
        lastRunDate,
        ran,
      });
      await saveSchedule(schedule, new Date(at));
      return vi.mocked(writeSchedule).mock.lastCall![1].lastRunDate;
    };
    // Turned on in the morning: due tonight, and not for the night before.
    expect(await saved({ enabled: false }, null, '2026-10-05T08:00:00Z')).toBe('2026-10-04');
    expect(await saved({ enabled: false }, '2026-01-01', '2026-10-05T23:45:00Z')).toBe(
      '2026-10-05',
    );
    // Moved to tonight after today's has run.
    expect(await saved({ time: '03:00' }, '2026-10-05', '2026-10-05T08:00:00Z')).toBe('2026-10-05');
    // Turned on at 08:00 with a time that had passed, then moved to tonight: none has run today.
    expect(await saved({ time: '03:00' }, '2026-10-05', '2026-10-05T08:01:00Z', false)).toBe(
      '2026-10-04',
    );
    // Another change leaves last night's, which was missed, due.
    expect(await saved({ keep: 3 }, '2026-10-03', '2026-10-05T08:00:00Z')).toBe('2026-10-03');
  });

  it('tries a day once, also when it cannot note that', async () => {
    vi.mocked(readSchedule).mockResolvedValue({ schedule, lastRunDate: '2026-10-03', ran: true });
    vi.mocked(writeSchedule).mockRejectedValue(new Error('EROFS'));
    vi.mocked(createBackup).mockReset();
    vi.mocked(createBackup).mockRejectedValue(new BackupError('The server cannot write there.'));
    await expect(runDueBackup(new Date('2026-10-05T07:00:00Z'))).rejects.toThrow(/cannot write/);
    await runDueBackup(new Date('2026-10-05T07:01:00Z'));
    expect(createBackup).toHaveBeenCalledTimes(1);
    vi.mocked(listBackups).mockResolvedValueOnce([]);
    expect((await backupOverview()).lastBackup?.error).toBe('The server cannot write there.');
    await expect(runDueBackup(new Date('2026-10-05T23:30:00Z'))).rejects.toThrow(/cannot write/);
  });
});

it('keeps looking for what a killed operation left, which is too new when the server starts', () => {
  vi.useFakeTimers();
  try {
    startBackupSchedule();
    vi.advanceTimersByTime(10 * 60_000);
    expect(vi.mocked(clearStaleWork).mock.calls.length).toBeGreaterThan(5);
    expect(clearStaleWork).toHaveBeenLastCalledWith(expect.any(String), { twice: true });
  } finally {
    vi.clearAllTimers();
    vi.useRealTimers();
  }
});

describe('clearing up after a restore that was cut off', () => {
  const NAME = 'dial-backup-2026-10-01_03-04-05-manual.zip';
  const outcome: RestoreOutcome = {
    manifest: {} as RestoreOutcome['manifest'],
    safetyBackup: null,
  };
  const looks = () => vi.mocked(dropLeftScratch).mock.calls.length;
  const minutes = (count: number) => vi.advanceTimersByTimeAsync(count * 60_000);

  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(dropLeftScratch).mockReset().mockResolvedValue();
    vi.mocked(createBackup).mockReset();
    vi.mocked(restoreBackup).mockReset();
    vi.mocked(writeSchedule).mockReset().mockResolvedValue();
    vi.mocked(readSchedule).mockResolvedValue({
      schedule: DEFAULT_BACKUP_SCHEDULE,
      lastRunDate: null,
      ran: false,
    });
  });
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it('looks again in the minutes after a start, and then no more', async () => {
    startBackupSchedule();
    expect(looks()).toBe(1);
    await minutes(2);
    expect(looks()).toBe(3);
    await minutes(60);
    expect(looks()).toBe(5);
  });

  it('does not count the times that Postgres could not be asked', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(dropLeftScratch).mockRejectedValue(new Error('connect ECONNREFUSED'));
    startBackupSchedule();
    await minutes(10);
    expect(looks()).toBe(11);
    expect(logged).toHaveBeenCalledTimes(11);
    logged.mockRestore();
    vi.mocked(dropLeftScratch).mockResolvedValue();
    await minutes(60);
    expect(looks()).toBe(16);
  });

  it('counts the times that Postgres refused, which it would each minute from then on', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const answer = (code: string) =>
      Object.assign(Object.create(postgres.PostgresError.prototype), { code }) as Error;
    // Still starting, or out of reach of a pooler, and then a session that this user may not end.
    for (const code of ['57P03', '08P01'])
      vi.mocked(dropLeftScratch).mockRejectedValueOnce(answer(code));
    vi.mocked(dropLeftScratch).mockRejectedValue(answer('42501'));
    startBackupSchedule();
    await minutes(60);
    expect(looks()).toBe(7);
    logged.mockRestore();
  });

  it('looks again after a restore here, which may have lost its connection', async () => {
    startBackupSchedule();
    await minutes(60);
    const before = looks();
    vi.mocked(restoreBackup).mockRejectedValueOnce(new BackupError('The connection was lost.'));
    await runRestore(NAME, null);
    await minutes(60);
    expect(looks()).toBe(before + 5);
  });

  it('does not look while a backup or a restore runs', async () => {
    startBackupSchedule();
    const backup = deferred<string>();
    vi.mocked(createBackup).mockReturnValueOnce(backup.promise);
    const backingUp = runBackup('manual');
    await minutes(10);
    expect(looks()).toBe(1);
    backup.resolve(NAME);
    await backingUp;

    const restore = deferred<RestoreOutcome>();
    vi.mocked(restoreBackup).mockReturnValueOnce(restore.promise);
    const restoring = runRestore(NAME, null);
    await minutes(10);
    expect(looks()).toBe(1);
    restore.resolve(outcome);
    await restoring;
    await minutes(1);
    expect(looks()).toBe(2);
  });

  it('is done before a scheduled backup of the same minute begins', async () => {
    vi.setSystemTime(new Date('2026-10-07T12:00:00Z'));
    vi.mocked(readSchedule).mockResolvedValue({
      schedule: { enabled: true, time: '03:00', timeZone: 'UTC', keep: 7 },
      lastRunDate: '2026-10-06',
      ran: true,
    });
    vi.mocked(createBackup).mockRejectedValue(new BackupError('No.'));
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const look = deferred<void>();
    vi.mocked(dropLeftScratch).mockReturnValueOnce(look.promise);
    startBackupSchedule();
    await minutes(0);
    expect(isBusy()).toBe(true);
    expect(createBackup).not.toHaveBeenCalled();
    look.resolve();
    await minutes(0);
    expect(createBackup).toHaveBeenCalledTimes(1);
    expect(isBusy()).toBe(false);
    logged.mockRestore();
  });

  it('is done before the next look, a backup or a restore begins', async () => {
    const look = deferred<void>();
    vi.mocked(dropLeftScratch).mockReturnValueOnce(look.promise);
    startBackupSchedule();
    await minutes(3);
    expect(looks()).toBe(1);

    vi.mocked(restoreBackup).mockResolvedValueOnce(outcome);
    const restoring = runRestore(NAME, null);
    // Claimed at once all the same: requests are turned away, and nothing else can start.
    expect(isBusy()).toBe(true);
    await minutes(1);
    expect(restoreBackup).not.toHaveBeenCalled();
    look.resolve();
    await restoring;
    expect(restoreBackup).toHaveBeenCalledTimes(1);

    const next = deferred<void>();
    vi.mocked(dropLeftScratch).mockReturnValueOnce(next.promise);
    await minutes(1);
    vi.mocked(createBackup).mockResolvedValueOnce(NAME);
    const backingUp = runBackup('manual');
    await minutes(1);
    expect(createBackup).not.toHaveBeenCalled();
    next.resolve();
    expect(await backingUp).toBe(NAME);
  });
});

describe('a scheduled backup that has yet to begin', () => {
  const pause = () => new Promise((resolve) => setTimeout(resolve, 20));
  const NAME = 'dial-backup-2026-10-05_12-00-00-scheduled.zip';
  /** What `schedule.json` holds, which is all that the next start goes by. */
  let file: ScheduleState;
  let logged: MockInstance<typeof console.error>;
  /** Due since long ago. The time differs in each test, as a run is tried only once. */
  const due = (time: string): ScheduleState => ({
    schedule: { enabled: true, time, timeZone: 'UTC', keep: 7 },
    lastRunDate: '2026-01-01',
    ran: true,
  });

  beforeEach(() => {
    logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    file = { schedule: DEFAULT_BACKUP_SCHEDULE, lastRunDate: null, ran: false };
    vi.mocked(readSchedule)
      .mockReset()
      .mockImplementation(async () => file);
    vi.mocked(writeSchedule)
      .mockReset()
      .mockImplementation(async (_dir, state) => {
        file = state;
      });
    vi.mocked(dropLeftScratch).mockReset().mockResolvedValue();
    vi.mocked(createBackup).mockReset().mockResolvedValue(NAME);
    vi.mocked(pruneBackups).mockClear();
    vi.mocked(listBackups).mockReset().mockResolvedValue([]);
  });
  afterEach(() => {
    logged.mockRestore();
  });

  /** Has the next write of the schedule wait, and says when it has begun. */
  function holdWrite() {
    const hold = deferred<void>();
    const begun = deferred<void>();
    vi.mocked(writeSchedule).mockImplementationOnce(async (_dir, state) => {
      begun.resolve();
      await hold.promise;
      file = state;
    });
    return { begun: begun.promise, release: () => hold.resolve() };
  }

  describe('when the server stops', () => {
    it('waits for a backup under way', async () => {
      const schedule = startBackupSchedule();
      const archive = deferred<string>();
      vi.mocked(createBackup).mockReturnValueOnce(archive.promise);
      const backup = runBackup('manual');
      const stopped = vi.fn();
      const stopping = schedule.stop().then(stopped);
      await pause();
      expect(stopped).not.toHaveBeenCalled();
      archive.resolve('dial-backup-2026-10-01_03-04-05-manual.zip');
      await backup;
      await stopping;
    });

    it('starts no scheduled backup any more, also not one it was about to', async () => {
      const state = deferred<ScheduleState>();
      vi.mocked(readSchedule).mockReturnValueOnce(state.promise);
      const schedule = startBackupSchedule();
      await schedule.stop();
      // Recorded as run and then cut off, it would be lost.
      state.resolve(due('00:00'));
      await pause();
      expect(createBackup).not.toHaveBeenCalled();
      expect(writeSchedule).not.toHaveBeenCalled();
    });

    it('leaves one that still waits to the next start', async () => {
      const look = deferred<void>();
      vi.mocked(dropLeftScratch).mockReturnValueOnce(look.promise);
      file = due('00:01');
      const before = (await backupOverview()).lastBackup;
      const schedule = startBackupSchedule();
      await pause();
      expect(isBusy()).toBe(true);
      const stopping = schedule.stop();
      look.resolve();
      await stopping;
      await pause();
      expect(createBackup).not.toHaveBeenCalled();
      expect(file).toEqual(due('00:01'));
      // Nothing went wrong, so nothing says so.
      expect(logged).not.toHaveBeenCalled();
      expect((await backupOverview()).lastBackup).toBe(before);
    });

    it('takes back that the day had its backup when it stops just then', async () => {
      file = due('00:02');
      const note = holdWrite();
      const schedule = startBackupSchedule();
      await note.begun;
      const stopping = schedule.stop();
      note.release();
      await stopping;
      expect(createBackup).not.toHaveBeenCalled();
      expect(file).toEqual(due('00:02'));
    });

    it('keeps what one of the last requests saves while it takes that back', async () => {
      file = due('00:03');
      const note = holdWrite();
      const takenBack = holdWrite();
      const schedule = startBackupSchedule();
      await note.begun;
      schedule.startNoMore();
      note.release();
      await takenBack.begun;
      const saving = saveSchedule({ ...file.schedule, keep: 3 });
      await pause();
      takenBack.release();
      await saving;
      await schedule.stop();
      const saved = due('00:03');
      expect(file).toEqual({ ...saved, schedule: { ...saved.schedule, keep: 3 } });
    });

    it('does not make one again that had begun', async () => {
      file = due('00:04');
      const archive = deferred<string>();
      vi.mocked(createBackup).mockReturnValueOnce(archive.promise);
      const schedule = startBackupSchedule();
      await vi.waitFor(() => expect(createBackup).toHaveBeenCalledTimes(1));
      const stopping = schedule.stop();
      await pause();
      expect(file.lastRunDate).not.toBe('2026-01-01');
      archive.resolve(NAME);
      await stopping;
    });

    it('is not held up without one', async () => {
      await startBackupSchedule().stop();
    });
  });

  describe('when an admin saves the schedule meanwhile', () => {
    const at = (time: string) => new Date(`2026-10-05T${time}:00Z`);
    const NOON = at('12:00');
    const made = () => vi.mocked(createBackup).mock.calls.length;
    const save = (change: Partial<ScheduleState['schedule']>) =>
      saveSchedule({ ...file.schedule, ...change }, NOON);

    let schedule: ReturnType<typeof startBackupSchedule>;
    afterEach(() => schedule.stop());

    /** Runs `saves` while the backup of `time` waits for a look at what a restore left. */
    async function whileItWaits(time: string, saves: () => Promise<void>) {
      const look = deferred<void>();
      vi.mocked(dropLeftScratch).mockReturnValueOnce(look.promise);
      schedule = startBackupSchedule();
      await pause();
      file = { ...due(time), lastRunDate: '2026-10-04' };
      const running = runDueBackup(NOON);
      await pause();
      expect(isBusy()).toBe(true);
      await saves();
      look.resolve();
      await running;
    }

    it('makes it, and goes by how many are to be kept now', async () => {
      await whileItWaits('03:00', () => save({ keep: 30 }));
      expect(file).toEqual({
        schedule: { ...due('03:00').schedule, keep: 30 },
        lastRunDate: '2026-10-05',
        ran: true,
      });
      expect(made()).toBe(1);
      expect(pruneBackups).toHaveBeenCalledWith(expect.any(String), 'scheduled', 30);
    });

    it('makes none when it was turned off', async () => {
      await whileItWaits('03:01', () => save({ enabled: false }));
      expect(file.schedule).toEqual({ ...due('03:01').schedule, enabled: false });
      expect(made()).toBe(0);
      expect(logged).not.toHaveBeenCalled();
    });

    it.each<[string, string, () => Promise<void>]>([
      ['moved to tonight', '03:02', () => save({ time: '23:30' })],
      [
        'turned off, and on again for tonight',
        '03:03',
        async () => {
          await save({ enabled: false });
          await save({ enabled: true, time: '23:30' });
        },
      ],
      [
        'moved twice',
        '03:04',
        async () => {
          await save({ time: '02:00' });
          await save({ time: '23:30' });
        },
      ],
    ])('makes one that day when it was %s', async (_what, time, saves) => {
      await whileItWaits(time, saves);
      expect(file.schedule).toEqual(due('23:30').schedule);
      // Its own time in each test, as a run is tried only once.
      const tonight = `23:3${time.at(-1)}`;
      file = { ...file, schedule: { ...file.schedule, time: tonight } };
      await runDueBackup(at(tonight));
      await runDueBackup(at('23:59'));
      expect(made()).toBe(1);
      expect(file).toMatchObject({ lastRunDate: '2026-10-05', ran: true });
    });

    it('makes one that day when it is moved to tonight just as the day is noted', async () => {
      schedule = startBackupSchedule();
      await pause();
      file = { ...due('03:05'), lastRunDate: '2026-10-04' };
      const note = holdWrite();
      const running = runDueBackup(NOON);
      await note.begun;
      const saving = save({ time: '23:35' });
      await pause();
      note.release();
      await saving;
      await running;
      expect(file.schedule).toEqual(due('23:35').schedule);
      await runDueBackup(at('23:59'));
      expect(made()).toBe(1);
    });
  });
});
