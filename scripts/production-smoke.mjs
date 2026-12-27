#!/usr/bin/env node
// Explicitly disposable: never reads an operator's .env or reuses a Compose project.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join as joinPath, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { API_PROTOCOL_VERSION } from '../packages/shared/src/protocol.ts';
import { checkOffline } from './production-offline.mjs';
import { checkRestore } from './production-restore.mjs';
import { interruption, requestLimit, until, within } from './production-waits.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const project = `dial_smoke_${randomBytes(6).toString('hex')}`;
const image = `dial:smoke-${project}`;
const work = mkdtempSync(joinPath(tmpdir(), 'dial-production-'));
const secret = () => randomBytes(32).toString('hex');
const envFile = joinPath(work, '.env');
const override = joinPath(work, 'override.yaml');
const settings = {
  DIAL_IMAGE: image,
  BETTER_AUTH_URL: 'https://dial.example.com',
  BETTER_AUTH_SECRET: secret(),
  POSTGRES_PASSWORD: secret(),
  ELECTRIC_SECRET: secret(),
};
// Compose takes a shell variable over the file, and dev.sh exports the development secrets.
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !(key in settings)));
writeFileSync(
  envFile,
  `${Object.entries(settings)
    .map(([key, value]) => `${key}=${value}`)
    .join('\n')}\n`,
  { mode: 0o600 },
);
writeFileSync(override, `services:\n  app:\n    ports: !override\n      - '127.0.0.1::3000'\n`);
const compose = [
  'compose',
  '--project-name',
  project,
  '--env-file',
  envFile,
  '--project-directory',
  root,
  '-f',
  joinPath(root, 'docker-compose.yml'),
  '-f',
  override,
];
function run(args, { capture = false, allowFailure = false } = {}) {
  const result = spawnSync('docker', args, {
    cwd: root,
    env,
    encoding: 'utf8',
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
  });
  if (!allowFailure && result.status !== 0) {
    if (capture) process.stderr.write(result.stderr ?? '');
    throw new Error(`Docker ${args[0]} failed (${result.status})`);
  }
  return result.stdout?.trim() ?? '';
}
const dc = (args, options) => run([...compose, ...args], options);
// Ctrl-C also reaches the running Docker command, whose failure leads to the teardown below.
// Without handlers it would end this process first and leave the project behind. Between
// Docker commands, as in the steps with a browser, the waits end instead.
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    interruption.abort(new Error(`Interrupted by ${signal}`));
  });
}
try {
  run(['build', '--target', 'production', '--build-arg', 'DIAL_CHANNEL=preview', '-t', image, '.']);
  dc(['up', '-d', '--wait', '--wait-timeout', '180']);
  const address = () => `http://${dc(['port', 'app', '3000'], { capture: true })}`;
  let base = address();

  const health = await fetch(`${base}/api/health`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { ok: true });
  assert.equal(
    health.headers.get('content-security-policy'),
    "default-src 'none'; frame-ancestors 'none'",
  );
  assert.equal((await fetch(`${base}/assets/missing.js`)).status, 404);

  const api = (path, { token, headers, body, method = body ? 'POST' : 'GET' } = {}) =>
    fetch(`${base}/api/${path}`, {
      method,
      headers: {
        'X-Dial-Protocol': String(API_PROTOCOL_VERSION),
        'Content-Type': 'application/json',
        Origin: 'https://dial.example.com',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: body && JSON.stringify(body),
      signal: requestLimit(),
    });
  const signUp = (name, headers, password = secret()) =>
    api('auth/sign-up/email', {
      headers,
      body: { name, email: `${name}@example.com`, password },
    });
  const sql = (query) =>
    dc([...['exec', '-T', 'postgres', 'psql', '-U', 'dial', '-d', 'dial', '-At', '-c'], query], {
      capture: true,
    });
  // Set before any device opens a shape, which could otherwise fail a write to the table.
  assert.equal(
    sql(
      "SELECT count(*) FROM pg_class WHERE oid IN ('bars'::regclass, 'bar_members'::regclass) AND relreplident = 'f'",
    ),
    '2',
  );
  const zonesOf = async (token) => {
    const response = await api(bars, { token });
    assert.equal(response.status, 200, await response.clone().text());
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const rows = new Map();
    for (const { key, value } of await response.json()) if (key) rows.set(key, value);
    return [...rows.values()].map((bar) => bar.time_zone);
  };
  for (const missing of ['', 'nothing']) {
    assert.equal((await api(missing)).status, 404, `/api/${missing}`);
  }
  const move = { method: 'PATCH', body: { timeZone: 'Asia/Tokyo' } };
  assert.equal((await api('bar', move)).status, 401);
  const newer = { 'X-Dial-Protocol': String(API_PROTOCOL_VERSION + 1) };
  assert.equal((await api('bar', { ...move, headers: newer })).status, 426);
  const bars = 'shapes/bars?offset=-1';
  assert.equal((await api(bars)).status, 401);
  assert.equal((await api(bars, { headers: newer })).status, 426);
  assert.equal((await fetch(`${base}/api/${bars}`)).status, 426);

  // The first account is the admin. After it, registration is closed to anyone uninvited.
  const first = await signUp('first', { 'X-Dial-Time-Zone': 'Europe/Berlin' });
  assert.equal(first.status, 200, await first.clone().text());
  assert.equal((await first.json()).user.role, 'admin');
  const admin = first.headers.get('set-auth-token');
  // Electric takes the secret it was given, through the proxy that knows whose rows to ask for.
  assert.deepEqual(await zonesOf(admin), ['Europe/Berlin']);
  const refused = await signUp('refused');
  assert.equal(refused.status, 403);
  assert.equal(
    (await refused.json()).message,
    'This server is not accepting new accounts. Ask its admin for an invite.',
  );
  const join = async (name, password) => {
    const { token } = await (await api('admin/invites', { token: admin, body: {} })).json();
    let joined = await signUp(name, { 'X-Dial-Invite': token }, password);
    // Sign-ups are limited in production, and this makes several in a row.
    const deadline = Date.now() + 120_000;
    while (joined.status === 429 && Date.now() < deadline) {
      await new Promise((settled) => setTimeout(settled, 2000));
      joined = await signUp(name, { 'X-Dial-Invite': token }, password);
    }
    assert.equal(joined.status, 200, await joined.clone().text());
    // Or the first thing a new account is asked would cover every page.
    const chosen = await api('user-settings', {
      method: 'PATCH',
      token: joined.headers.get('set-auth-token'),
      body: { mode: 'streamlined' },
    });
    assert.equal(chosen.status, 200);
    return joined;
  };
  const invited = await join('invited');
  const member = invited.headers.get('set-auth-token');
  assert.deepEqual(await zonesOf(member), ['UTC']);
  assert.equal((await api('admin/users', { token: member })).status, 403);
  const moved = await api('bar', { ...move, token: member });
  assert.equal(typeof (await moved.json()).txid, 'number');
  const zones = sql(
    'SELECT u.email, b.time_zone FROM bars b JOIN bar_members m ON m.bar_id = b.id ' +
      'JOIN "user" u ON u.id = m.user_id ORDER BY u.email',
  );
  assert.equal(zones, 'first@example.com|Europe/Berlin\ninvited@example.com|Asia/Tokyo');

  const page = await fetch(base);
  const html = await page.text();
  assert.match(html, /<title>Dial<\/title>/);
  assert.equal(page.headers.get('cache-control'), 'no-cache');
  assert.match(page.headers.get('content-security-policy') ?? '', /frame-ancestors 'none'/);
  assert.equal(page.headers.get('strict-transport-security'), 'max-age=31536000');
  // A client-side route is the same page, and its script is served as one.
  assert.equal(await (await fetch(`${base}/some/page`)).text(), html);
  const script = html.match(/src="(\/assets\/[^"]+\.js)"/)?.[1];
  assert.ok(script);
  const asset = await fetch(base + script);
  assert.equal(asset.status, 200);
  assert.match(asset.headers.get('content-type') ?? '', /javascript/);

  // A browser asks for these on every check for an update, so nothing may keep old ones.
  for (const [path, type] of [
    ['/sw.js', /javascript/],
    ['/build.json', /json/],
  ]) {
    const file = await fetch(base + path);
    assert.equal(file.status, 200, path);
    assert.equal(file.headers.get('cache-control'), 'no-store', path);
    assert.match(file.headers.get('content-type') ?? '', type, path);
  }
  const manifest = await (await fetch(`${base}/manifest.webmanifest`)).json();
  assert.equal(manifest.name, 'Dial Preview');
  for (const { src } of manifest.icons) {
    const icon = await fetch(base + src);
    assert.equal(icon.headers.get('content-type'), 'image/png', src);
  }

  // Stopped by Docker while an app waits for changes, a browser holds a connection it sent nothing
  // on, and a backup runs. Docker kills a server that takes 10 s, with exit code 137.
  const checkStop = async () => {
    const readShape = (query) =>
      api(`shapes/bars?${query}`, { token: admin }).then(async (response) => {
        assert.equal(response.status, 200);
        await response.text();
        return response.headers;
      });
    const stop = async () => {
      const container = dc(['ps', '-q', 'app'], { capture: true });
      const started = Date.now();
      dc(['stop', 'app']);
      const took = Date.now() - started;
      const code = run(['inspect', '-f', '{{.State.ExitCode}}', container], { capture: true });
      assert.equal(code, '0');
      return took;
    };
    const startAgain = () => {
      dc(['up', '-d', '--wait', '--wait-timeout', '180', 'app']);
      base = address();
    };

    let query = 'offset=-1';
    for (;;) {
      const headers = await readShape(query);
      query = `offset=${headers.get('electric-offset')}&handle=${headers.get('electric-handle')}`;
      if (headers.has('electric-up-to-date')) break;
    }
    let polling = true;
    const poll = readShape(`${query}&live=true`)
      .catch(() => {})
      .finally(() => {
        polling = false;
      });
    const silent = connect(Number(new URL(base).port), '127.0.0.1').on('error', () => {});
    await new Promise((settled) => setTimeout(settled, 1000));
    assert.ok(polling, 'The app waits for changes');
    const took = await stop();
    assert.ok(took < 4000, `Stopping took ${took} ms`);
    await within('the request for changes ends', poll);
    silent.destroy();
    startAgain();

    // The dump waits for this lock, so the backup is still under way when the server is stopped.
    const lock = spawn(
      'docker',
      [
        ...[...compose, 'exec', '-T', 'postgres', 'psql', '-U', 'dial', '-d', 'dial', '-c'],
        'BEGIN; LOCK TABLE bars IN ACCESS EXCLUSIVE MODE; SELECT pg_sleep(4); COMMIT;',
      ],
      { cwd: root, env, stdio: 'ignore' },
    );
    const released = new Promise((settled) => lock.once('close', settled));
    const locks = (granted) =>
      sql(
        "SELECT count(*) FROM pg_locks WHERE relation = 'bars'::regclass " +
          `AND ${granted ? "mode = 'AccessExclusiveLock' AND granted" : 'NOT granted'}`,
      ) !== '0';
    await until('the table is locked', async () => locks(true));
    assert.equal((await api('admin/backups', { token: admin, body: {} })).status, 202);
    await until('the backup waits for the table', async () => locks(false));
    await stop();
    await within('the lock ends', released);
    startAgain();
    const { backups } = await (await api('admin/backups', { token: admin })).json();
    assert.deepEqual(
      backups.map(({ kind, problem }) => ({ kind, problem })),
      [{ kind: 'manual', problem: null }],
      'The backup was finished before the server stopped',
    );
  };

  // Each with an account and a browser of its own. The restore replaces every account's data.
  await checkOffline({ upstream: base, origin: 'https://dial.example.com', join });
  await checkStop();
  await checkRestore({
    root,
    origin: 'https://dial.example.com',
    address,
    api,
    sql,
    join,
    composeEnv: {
      ...env,
      COMPOSE_PROJECT_NAME: project,
      COMPOSE_ENV_FILES: envFile,
      COMPOSE_FILE: [joinPath(root, 'docker-compose.yml'), override].join(delimiter),
    },
  });

  const migrations = sql('SELECT to_regclass($$drizzle.__drizzle_migrations$$)');
  assert.equal(migrations, 'drizzle.__drizzle_migrations');
  // Docker's stop signal reaches the server, which exits by itself instead of being killed.
  dc(['stop', 'app']);
  const stopped = dc(['ps', '-a', '--format', '{{.ExitCode}}', 'app'], { capture: true });
  assert.equal(stopped, '0');
  // A new release backs up before its migrations, once, and starts without one it cannot make.
  const start = (version, ...options) =>
    dc(
      [
        ...['run', '--rm', '-T', '-e', `DIAL_VERSION=${version}`, ...options],
        ...['app', '/bin/sh', '-c', 'node dist/db/migrate.mjs 2>&1'],
      ],
      { capture: true },
    );
  // This image has none, so the first one with a release is new too.
  assert.match(start('0.0.1'), /Backed up the database before the update/);
  assert.doesNotMatch(start('0.0.1'), /Backed up/);
  // As on a full disk, each attempt fails: here pg_dump is not found.
  const without = start('0.0.2', '-e', 'PATH=/usr/local/bin');
  assert.match(without, /Updating without a backup/);
  assert.match(without, /Migrations applied/);
  assert.match(start('0.0.3'), /Backed up the database before the update as .*-update\.zip/);
  assert.doesNotMatch(start('0.0.3'), /Backed up/);
  // Signals are delivered between Docker commands, which block this process.
  await new Promise((settled) => setImmediate(settled));
  interruption.signal.throwIfAborted();
  console.log(
    'PASS: production build, boot, migrations, health, accounts, invites, the protocol gate, sync, web app, offline use, updates, security headers, backup and restore, and a clean stop with an app connected and during a backup.',
  );
} catch (error) {
  if (!interruption.signal.aborted) dc(['logs', '--tail', '80'], { allowFailure: true });
  throw error;
} finally {
  dc(['down', '--volumes', '--remove-orphans'], { allowFailure: true });
  run(['image', 'rm', image], { allowFailure: true });
  rmSync(work, { recursive: true, force: true });
}
// A browser that did not close would keep this process waiting.
process.exit();
