#!/usr/bin/env node
// Explicitly disposable: never reads an operator's .env or reuses a Compose project.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { API_PROTOCOL_VERSION } from '../packages/shared/src/protocol.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const project = `dial_smoke_${randomBytes(6).toString('hex')}`;
const image = `dial:smoke-${project}`;
const work = mkdtempSync(join(tmpdir(), 'dial-production-'));
const secret = () => randomBytes(32).toString('hex');
const envFile = join(work, '.env');
const override = join(work, 'override.yaml');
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
  join(root, 'docker-compose.yml'),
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
// Without handlers it would end this process first and leave the project behind.
let interrupted = false;
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    interrupted = true;
  });
}
try {
  run(['build', '--target', 'production', '--build-arg', 'DIAL_CHANNEL=preview', '-t', image, '.']);
  dc(['up', '-d', '--wait', '--wait-timeout', '180']);
  const base = `http://${dc(['port', 'app', '3000'], { capture: true })}`;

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
    });
  const signUp = (name, headers) =>
    api('auth/sign-up/email', {
      headers,
      body: { name, email: `${name}@example.com`, password: secret() },
    });
  const sql = (query) =>
    dc([...['exec', '-T', 'postgres', 'psql', '-U', 'dial', '-d', 'dial', '-At', '-c'], query], {
      capture: true,
    });
  for (const missing of ['', 'nothing']) {
    assert.equal((await api(missing)).status, 404, `/api/${missing}`);
  }
  const move = { method: 'PATCH', body: { timeZone: 'Asia/Tokyo' } };
  assert.equal((await api('bar', move)).status, 401);
  const newer = { 'X-Dial-Protocol': String(API_PROTOCOL_VERSION + 1) };
  assert.equal((await api('bar', { ...move, headers: newer })).status, 426);

  // The first account is the admin. After it, registration is closed to anyone uninvited.
  const first = await signUp('first', { 'X-Dial-Time-Zone': 'Europe/Berlin' });
  assert.equal(first.status, 200, await first.clone().text());
  assert.equal((await first.json()).user.role, 'admin');
  const admin = first.headers.get('set-auth-token');
  const refused = await signUp('refused');
  assert.equal(refused.status, 403);
  assert.equal(
    (await refused.json()).message,
    'This server is not accepting new accounts. Ask its admin for an invite.',
  );
  const { token: invite } = await (await api('admin/invites', { token: admin, body: {} })).json();
  let invited = await signUp('invited', { 'X-Dial-Invite': invite });
  // Sign-ups are limited in production, and this makes several in a row.
  while (invited.status === 429) {
    await new Promise((settled) => setTimeout(settled, 2000));
    invited = await signUp('invited', { 'X-Dial-Invite': invite });
  }
  assert.equal(invited.status, 200, await invited.clone().text());
  const member = invited.headers.get('set-auth-token');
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

  const migrations = sql('SELECT to_regclass($$drizzle.__drizzle_migrations$$)');
  assert.equal(migrations, 'drizzle.__drizzle_migrations');
  // Docker's stop signal reaches the server, which exits by itself instead of being killed.
  dc(['stop', 'app']);
  const stopped = dc(['ps', '-a', '--format', '{{.ExitCode}}', 'app'], { capture: true });
  assert.equal(stopped, '0');
  // Signals are delivered between Docker commands, which block this process.
  await new Promise((settled) => setImmediate(settled));
  assert.ok(!interrupted, 'interrupted');
  console.log(
    'PASS: production build, boot, migrations, health, accounts, invites, the protocol gate, web app, security headers and shutdown.',
  );
} catch (error) {
  dc(['logs', '--tail', '80'], { allowFailure: true });
  throw error;
} finally {
  dc(['down', '--volumes', '--remove-orphans'], { allowFailure: true });
  run(['image', 'rm', image], { allowFailure: true });
  rmSync(work, { recursive: true, force: true });
}
