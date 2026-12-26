import { spawnSync } from 'node:child_process';
import { mkdtemp, readdir, rm, statfs } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  API_PROTOCOL_HEADER,
  API_PROTOCOL_VERSION,
  backupAccessSchema,
  backupItemSchema,
  backupOverviewSchema,
  backupStartedSchema,
} from '@dial/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  startTestServer,
  type TestAccount,
  type TestServer,
  TURN_TIMEOUT,
  takeRestoreTurn,
  testPostgres,
} from '../testing/server';

vi.mock('node:fs/promises', async (actual) => {
  const fs = await actual<typeof import('node:fs/promises')>();
  return { ...fs, statfs: vi.fn(fs.statfs) };
});

const available = Boolean(testPostgres) && spawnSync('pg_dump', ['--version']).status === 0;

// Run inside the worktree stack, with the real pg_dump, pg_restore and psql.
describe.skipIf(!available)('server backups through the API', { timeout: 120_000 }, () => {
  let endTurn: (() => Promise<void>) | undefined;
  let server: TestServer;
  let sql: TestServer['sql'];
  let dir: string;
  let ada: TestAccount;
  let bob: TestAccount;
  let access: typeof import('../backups/access');

  const backups = (path = '', options: Parameters<TestServer['request']>[1] = {}) =>
    server.request(`admin/backups${path}`, { as: ada, ...options });
  async function overview() {
    const response = await backups();
    expect(response.status, await response.clone().text()).toBe(200);
    return backupOverviewSchema.parse(await response.json());
  }
  /** Waits for the server to finish what it is doing, through the 503s of a restore. */
  async function settled() {
    for (let attempt = 0; attempt < 600; attempt += 1) {
      const response = await backups();
      if (response.status === 200) {
        const state = backupOverviewSchema.parse(await response.json());
        if (state.running === null) return state;
      } else {
        expect(response.status).toBe(503);
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error('The server stayed busy');
  }
  /** A plain link's request, as a browser makes it: no token and no protocol header. */
  const download = (name: string, ticket: string) =>
    server.app.request(
      `${server.origin}/api/admin/backups/${name}/download?access=${encodeURIComponent(ticket)}`,
    );

  beforeAll(async () => {
    endTurn = await takeRestoreTurn();
    dir = await mkdtemp(join(tmpdir(), 'dial-backup-routes-'));
    vi.stubEnv('DIAL_BACKUPS_DIR', dir);
    server = await startTestServer('backup_routes');
    ({ sql } = server);
    access = await import('../backups/access');
    ada = await server.account('UTC');
    bob = await server.account('UTC');
  }, TURN_TIMEOUT);
  afterAll(async () => {
    // A test that failed may leave a restore running, which needs the database a while yet.
    const { isBusy } = await import('../backups/service');
    while (isBusy()) await new Promise((resolve) => setTimeout(resolve, 100));
    await server?.stop();
    if (dir) await rm(dir, { recursive: true, force: true });
    await endTurn?.();
  });

  it('answers only the server’s admin', async () => {
    const name = 'dial-backup-2026-10-01_03-04-05-manual.zip';
    for (const [method, path] of [
      ['GET', ''],
      ['POST', ''],
      ['PUT', '/schedule'],
      ['POST', '/upload'],
      ['GET', `/${name}/access`],
      ['DELETE', `/${name}`],
      ['POST', `/${name}/restore`],
    ] as const) {
      const body = method === 'GET' ? undefined : {};
      const response = await backups(path, { method, as: bob, body });
      expect(response.status, `${method} ${path}`).toBe(403);
    }
    // A ticket names its user, who must still be an admin when the link opens.
    expect((await download(name, access.issueBackupAccess(bob.id, name))).status).toBe(401);
  });

  it('makes, downloads, uploads and deletes backups', async () => {
    expect(await overview()).toMatchObject({ backups: [], running: null, lastBackup: null });
    const started = await backups('', { body: {} });
    expect(started.status).toBe(202);
    const { startedAt } = backupStartedSchema.parse(await started.json());
    // A second one waits for the first.
    expect((await backups('', { body: {} })).status).toBe(409);
    const done = await settled();
    expect(done.lastBackup).toMatchObject({ error: null });
    const name = done.lastBackup!.name!;
    expect(done.backups).toEqual([
      expect.objectContaining({ name, kind: 'manual', users: 2, problem: null }),
    ]);
    expect(done.backups[0]!.createdAt > startedAt).toBe(true);

    const { access: ticket } = backupAccessSchema.parse(
      await (await backups(`/${name}/access`)).json(),
    );
    const file = await download(name, ticket);
    expect(file.status).toBe(200);
    expect(file.headers.get('content-type')).toBe('application/zip');
    expect(file.headers.get('content-disposition')).toBe(`attachment; filename="${name}"`);
    // A ticket opens only the file it names.
    expect((await download(done.backups[0]!.name.replace('manual', 'update'), ticket)).status).toBe(
      401,
    );
    const bytes = new Uint8Array(await file.arrayBuffer());

    const uploaded = await server.app.request(`${server.origin}/api/admin/backups/upload`, {
      method: 'POST',
      headers: {
        [API_PROTOCOL_HEADER]: String(API_PROTOCOL_VERSION),
        Authorization: `Bearer ${ada.token}`,
        'Content-Type': 'application/octet-stream',
      },
      body: bytes,
    });
    expect(uploaded.status, await uploaded.clone().text()).toBe(201);
    const added = backupItemSchema.parse(await uploaded.json());
    expect(added).toMatchObject({ kind: 'upload', users: 2, problem: null });

    const junk = await server.app.request(`${server.origin}/api/admin/backups/upload`, {
      method: 'POST',
      headers: {
        [API_PROTOCOL_HEADER]: String(API_PROTOCOL_VERSION),
        Authorization: `Bearer ${ada.token}`,
      },
      body: 'not a backup',
    });
    expect(junk.status).toBe(400);

    expect((await backups(`/${added.name}`, { method: 'DELETE' })).status).toBe(200);
    expect((await overview()).backups.map((backup) => backup.name)).toEqual([name]);
    // A name that is not a backup's never reaches the disk.
    expect((await backups('/..%2Fschedule.json', { method: 'DELETE' })).status).toBe(400);
  });

  it('saves the daily schedule beside the backups', async () => {
    const schedule = { enabled: true, time: '04:30', timeZone: 'Europe/Berlin', keep: 3 };
    expect((await backups('/schedule', { method: 'PUT', body: schedule })).status).toBe(200);
    expect((await overview()).schedule).toEqual(schedule);
    const bad = { ...schedule, timeZone: 'Mars/Olympus' };
    expect((await backups('/schedule', { method: 'PUT', body: bad })).status).toBe(400);
  });

  it('starts a moved schedule tomorrow, but keeps a backup still due today due', async () => {
    const { saveSchedule } = await import('../backups/service');
    const { readSchedule } = await import('../backups/store');
    const schedule = { enabled: true, time: '03:00', timeZone: 'UTC', keep: 7 };
    await saveSchedule(schedule, new Date('2026-10-01T02:00:00Z'));
    const { lastRunDate } = await readSchedule(dir);
    expect(lastRunDate).not.toBe('2026-10-01');
    // Due at 03:00, perhaps put off by a restore that was running then.
    const later = new Date('2026-10-01T03:10:00Z');
    await saveSchedule({ ...schedule, keep: 8 }, later);
    expect((await readSchedule(dir)).lastRunDate).toBe(lastRunDate);
    await saveSchedule({ ...schedule, keep: 8, time: '03:05' }, later);
    expect((await readSchedule(dir)).lastRunDate).toBe('2026-10-01');
  });

  it('stops an upload before it fills the disk, whatever it says of its size', async () => {
    const nearlyFull = { bavail: 70, bsize: 1024 * 1024 } as never;
    vi.mocked(statfs).mockResolvedValueOnce(nearlyFull).mockResolvedValueOnce(nearlyFull);
    const upload = await server.app.request(`${server.origin}/api/admin/backups/upload`, {
      method: 'POST',
      headers: {
        [API_PROTOCOL_HEADER]: String(API_PROTOCOL_VERSION),
        Authorization: `Bearer ${ada.token}`,
      },
      body: new Uint8Array(8 * 1024 * 1024),
    });
    expect(upload.status).toBe(400);
    expect(await upload.json()).toEqual({
      error: 'There is not enough free space for this backup.',
    });
    expect(await readdir(join(dir, '.tmp'))).toEqual([]);
  });

  it('restores while turning requests away, and keeps the admin who asked signed in', async () => {
    const zone = async () => (await sql`SELECT time_zone FROM bars WHERE id=${ada.barId}`)[0]!;
    expect((await backups('', { body: {} })).status).toBe(202);
    const name = (await settled()).lastBackup!.name!;
    const move = { method: 'PATCH', body: { timeZone: 'Asia/Tokyo' }, as: ada };
    expect((await server.request('bar', move)).status).toBe(200);
    expect(await zone()).toEqual({ time_zone: 'Asia/Tokyo' });
    const late = await server.account('UTC');

    const restoring = await backups(`/${name}/restore`, { method: 'POST' });
    expect(restoring.status).toBe(202);
    // The restore has the server from the moment it answers.
    const refused = await server.request('bar', move);
    expect(refused.status).toBe(503);
    expect(refused.headers.get('Retry-After')).toBe('3');

    const done = await settled();
    expect(done.lastRestore).toMatchObject({ name, error: null });
    expect(done.lastRestore!.safetyBackup).toMatch(/-pre-restore(-\d+)?\.zip$/);
    expect(done.current).toEqual({ users: 2, brews: 0 });
    expect(await zone()).toEqual({ time_zone: 'UTC' });
    // The admin goes on with the session they had; everyone else signs in again.
    expect((await server.request('bar', move)).status).toBe(200);
    for (const as of [bob, late]) {
      expect((await server.request('bar', { ...move, as })).status).toBe(401);
    }
  });

  it('goes on as before, and says why, when a restore fails', async () => {
    expect((await backups('', { body: {} })).status).toBe(202);
    const name = (await settled()).lastBackup!.name!;
    await sql`ALTER TABLE bars ADD CONSTRAINT broken CHECK (false) NOT VALID`;
    expect((await backups(`/${name}/restore`, { method: 'POST' })).status).toBe(202);
    const done = await settled();
    await sql`ALTER TABLE bars DROP CONSTRAINT broken`;
    expect(done.lastRestore).toMatchObject({ name, safetyBackup: null });
    expect(done.lastRestore!.error).toMatch(/^psql failed/);
    const move = { method: 'PATCH', body: { timeZone: 'Asia/Seoul' }, as: ada };
    expect((await server.request('bar', move)).status).toBe(200);
  });
});
