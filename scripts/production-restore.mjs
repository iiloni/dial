// Backups on the built image: made and restored with the host's script, as an operator does, while
// a phone is away with a change of its own. Run by `production-smoke.mjs`. `e2e/restore.spec.ts`
// has what each kind of device does.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as joinPath } from 'node:path';
import { chromium } from '@playwright/test';
import { openBrowser, showsZone, startProxy, until, worksOffline } from './production-offline.mjs';

/**
 * `address` says where the server is now, `api` calls it, and `composeEnv` points `docker compose`
 * at the smoke test's project.
 */
export async function checkRestore({ root, origin, address, api, sql, join, composeEnv }) {
  const work = mkdtempSync(joinPath(tmpdir(), 'dial-backup-'));
  const script = (args, { fails = false } = {}) => {
    const { status, stdout, stderr } = spawnSync(joinPath(root, 'scripts/backup.sh'), args, {
      cwd: work,
      env: { ...composeEnv, DIAL_COMPOSE_DIR: root },
      encoding: 'utf8',
      input: '',
    });
    assert.equal(status !== 0, fails, `backup.sh ${args.join(' ')}\n${stdout}\n${stderr}`);
    return stdout + stderr;
  };
  /** Every row but the sessions, as one fingerprint. */
  const fingerprint = () => {
    const tables = sql(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'session' ORDER BY 1",
    ).split('\n');
    const rows = (table) =>
      `SELECT '${table}' AS t, md5(coalesce(string_agg(r::text, E'\\n' ORDER BY r::text), '')) AS h FROM "${table}" r`;
    return sql(
      `SELECT string_agg(t || h, ' ' ORDER BY t) FROM (${tables.map(rows).join(' UNION ALL ')}) x`,
    );
  };

  const password = 'the-same-after-a-restore';
  const joined = await join('restored', password);
  const { user } = await joined.json();
  const token = joined.headers.get('set-auth-token');
  const move = async (timeZone) => {
    const response = await api('bar', { method: 'PATCH', body: { timeZone }, token });
    assert.equal(response.status, 200);
  };
  await move('Asia/Tokyo');

  const backup = script(['create']).split(/\s+/)[0];
  assert.match(backup, /^dial-backup-[\d_-]+-manual\.zip$/);
  const then = fingerprint();
  assert.ok(script(['list']).includes(backup));
  assert.match(script(['inspect', backup]), /Every file matches its checksum/);
  const file = joinPath(work, 'copy.zip');
  script(['export', backup, 'copy.zip']);
  assert.equal(statSync(file).mode & 0o777, 0o600);

  const proxy = await startProxy(address(), origin);
  const { browser, context } = await openBrowser(chromium, proxy, { token, user });
  let page = await context.newPage();
  try {
    await page.goto('/settings/bar');
    await showsZone(page, 'Asia/Tokyo');
    await worksOffline(page);
    await move('Asia/Seoul');
    await showsZone(page, 'Asia/Seoul');
    // Streamed rows are shown before they are stored.
    await page.waitForTimeout(3000);
    // The phone goes away with a row newer than the backup, and turns the bar's zone to its own.
    proxy.connection = 'down';
    await page.reload();
    await page.getByRole('button', { name: 'Use America/New_York' }).click();
    await showsZone(page, 'America/New_York');
    await page.close();

    // One that is damaged changes nothing, and the server runs on.
    const damaged = readFileSync(file);
    damaged[damaged.indexOf('PGDMP') + 5000] ^= 0xff;
    writeFileSync(joinPath(work, 'damaged.zip'), damaged);
    const now = fingerprint();
    assert.match(script(['restore', 'damaged.zip', '-y'], { fails: true }), /does not match/);
    // It asks first, and takes no answer for a no.
    const asked = script(['restore', backup], { fails: true });
    assert.match(asked, /This backup was made .* ago/);
    assert.match(asked, /everyone has to sign in again/);
    assert.equal(fingerprint(), now);
    assert.equal((await fetch(`${address()}/api/health`)).status, 200);

    assert.match(script(['restore', 'copy.zip', '-y']), /Restored the backup made at/);
    assert.equal(fingerprint(), then);
    assert.equal(sql('SELECT count(*) FROM session'), '0');
    const left = "SELECT datname FROM pg_database WHERE datname LIKE 'dial_restore_%'";
    assert.equal(sql(left), '');
    assert.match(script(['list']), /-pre-restore\.zip/);

    // The phone opens as it was left, and its change waits for it to sign in again.
    page = await context.newPage();
    await page.goto('/settings/bar');
    await showsZone(page, 'America/New_York');
    proxy.upstream = address();
    proxy.connection = 'up';
    const signedOut = page.locator('[data-sync-indicator]').filter({ hasText: 'Signed out' });
    await signedOut.getByRole('button').click({ timeout: 60_000 });
    await page
      .getByRole('dialog', { name: 'Signed out' })
      .getByRole('button', { name: 'Sign in again' })
      .click();
    await page.getByLabel('Email').fill(user.email);
    await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    const zone = () =>
      sql(
        `SELECT time_zone FROM bars JOIN bar_members ON bar_id = bars.id WHERE user_id = '${user.id}'`,
      );
    await until('the queued change reaches the restored server', async () => {
      return zone() === 'America/New_York';
    });
    await showsZone(page, 'America/New_York');
    console.log('PASS: backup and restore with scripts/backup.sh, and a phone that was away.');
  } catch (error) {
    if (!page.isClosed()) console.error(await page.locator('body').innerText());
    throw error;
  } finally {
    await browser.close();
    proxy.stop();
    rmSync(work, { recursive: true, force: true });
  }
}
