import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type TestContext, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const path = (name: string) => fileURLToPath(new URL(`../${name}`, import.meta.url));
const read = (name: string) => readFileSync(path(name), 'utf8');

test('Dial beside other apps runs the same app as Dial alone', () => {
  const alone = read('docker-compose.yml');
  const shared = read('deploy/shared/compose.dial.yaml');
  const service = (file: string, name: string) => {
    const body = new RegExp(`^  ${name}:\\n((?: {4}.*\\n| *\\n)+)`, 'm').exec(file)?.[1];
    assert.ok(body, `No service ${name}`);
    return body;
  };
  const settings = (body: string) =>
    [...(/^ {4}environment:\n((?: {6}.*\n)+)/m.exec(body)?.[1] ?? '').matchAll(/^ {6}(\w+):/gm)]
      .map((match) => match[1])
      .filter((name) => name !== 'AUTH_RATE_LIMIT' && name !== 'ELECTRIC_REPLICATION_STREAM_ID')
      .sort();
  const image = (body: string) => /^ {4}image: (.+)$/m.exec(body)?.[1];
  assert.deepEqual(settings(service(shared, 'dial')), settings(service(alone, 'app')));
  assert.equal(image(service(shared, 'dial')), image(service(alone, 'app')));
  const electric = service(shared, 'dial-electric');
  assert.deepEqual(settings(electric), settings(service(alone, 'electric')));
  assert.equal(image(electric), image(service(alone, 'electric')));
  // Two Electrics on one Postgres need slots of different names.
  assert.match(electric, /ELECTRIC_REPLICATION_STREAM_ID: dial\n/);
  assert.equal(image(service(shared, 'dial-database')), image(service(alone, 'postgres')));
  // Nothing of the other apps is replaced: the file adds no service or volume of their names.
  const names = [...shared.matchAll(/^ {2}([\w-]+):/gm)].map((match) => match[1]);
  assert.ok(names.length > 0 && names.every((name) => /^dial(\W|_|$)/.test(name)), names.join());
});

/** A deployment folder with both scripts, and a `docker` that only writes down what it is asked. */
function deployment(t: TestContext, env = '', composeFile = 'compose.yaml') {
  const cwd = mkdtempSync(join(tmpdir(), 'dial-update-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const name of ['update.sh', 'backup.sh'])
    copyFileSync(path(`scripts/${name}`), join(cwd, name));
  writeFileSync(join(cwd, composeFile), '');
  writeFileSync(join(cwd, '.env'), env);
  writeFileSync(
    join(cwd, 'docker'),
    `#!/usr/bin/env bash
echo "$*" >> calls
[[ "$*" != *cli.mjs* ]] || echo "backup by $DIAL_IMAGE" >> calls
case "$*" in
  "compose ps --status running"*) echo "\${RUNNING-dial-1}" ;;
  "compose ps"*) echo "$CONTAINER" ;;
  inspect*) echo image-id ;;
  "image inspect"*) echo "ghcr.io/iiloni/dial@sha256:before" ;;
  *"cli.mjs create"*) exit "\${BACKUP_STATUS:-0}" ;;
  "compose up"*) exit "\${UP_STATUS:-0}" ;;
esac
`,
  );
  chmodSync(join(cwd, 'docker'), 0o755);
  return (options: Record<string, string> = {}, ...args: string[]) => {
    rmSync(join(cwd, 'calls'), { force: true });
    const result = spawnSync(join(cwd, 'update.sh'), args, {
      env: { PATH: `${cwd}:${process.env.PATH}`, CONTAINER: 'dial-1', ...options },
      encoding: 'utf8',
    });
    const calls = existsSync(join(cwd, 'calls')) ? readFileSync(join(cwd, 'calls'), 'utf8') : '';
    return { ...result, calls: calls.split('\n') };
  };
}
const pull = (service: string) => `compose pull --ignore-buildable ${service}`;
const up = (service: string) => `compose up -d --no-deps --build --wait ${service}`;

test('an update backs up first, replaces only the app and names the image before', (t) => {
  const { status, stdout, stderr, calls } = deployment(t)();
  assert.equal(status, 0, stderr);
  const backup = calls.findIndex((call) => call.includes('cli.mjs create --kind update'));
  assert.ok(backup >= 0 && backup < calls.indexOf(pull('app')), calls.join('\n'));
  assert.ok(calls.indexOf(pull('app')) < calls.indexOf(up('app')), calls.join('\n'));
  assert.match(stdout, /It ran ghcr\.io\/iiloni\/dial@sha256:before before\.\n$/);
});

test('an update stops at a backup that failed, unless told to go without', (t) => {
  const update = deployment(t);
  const failed = update({ BACKUP_STATUS: '1' });
  assert.notEqual(failed.status, 0);
  assert.ok(!failed.calls.some((call) => /^compose (pull|up)/.test(call)), failed.calls.join('\n'));
  const skipped = update({ BACKUP_STATUS: '1' }, '--skip-backup');
  assert.equal(skipped.status, 0, skipped.stderr);
  assert.ok(skipped.calls.includes(up('app')));
  assert.equal(update({}, '--skip').status, 2);
});

test('beside other apps, both scripts take the name of Dial’s service from .env', (t) => {
  const { status, stderr, calls } = deployment(t, 'DIAL_URL=x\nDIAL_APP_SERVICE=dial\n')();
  assert.equal(status, 0, stderr);
  assert.ok(calls.includes('compose exec -T dial node dist/backups/cli.mjs create --kind update'));
  assert.ok(calls.includes(up('dial')));
  assert.ok(!calls.some((call) => /\bapp$/.test(call)), calls.join('\n'));
});

test('a Compose file of any name is found by what .env says', (t) => {
  const { status, stderr } = deployment(t, 'COMPOSE_FILE=stack.yml\n', 'stack.yml')();
  assert.equal(status, 0, stderr);
  const lost = deployment(t, '', 'stack.yml')();
  assert.equal(lost.status, 1);
  assert.match(lost.stderr, /Set DIAL_COMPOSE_DIR/);
});

test('a stopped Dial is backed up by the version it ran, not the one .env names next', (t) => {
  const { status, stderr, calls } = deployment(
    t,
    'DIAL_IMAGE=ghcr.io/iiloni/dial:next\n',
  )({
    RUNNING: '',
  });
  assert.equal(status, 0, stderr);
  assert.ok(
    calls.some((call) => call.startsWith('compose run --rm -T app node')),
    calls.join('\n'),
  );
  assert.ok(calls.includes('backup by image-id'), calls.join('\n'));
});

test('a first start has nothing to back up, and one that fails says how to go on', (t) => {
  const update = deployment(t);
  const first = update({ CONTAINER: '' });
  assert.equal(first.status, 0, first.stderr);
  assert.ok(!first.calls.some((call) => call.includes('cli.mjs')));
  const broken = update({ UP_STATUS: '1' });
  assert.equal(broken.status, 1);
  assert.match(broken.stderr, /docker compose logs app[\s\S]+It ran .+ before\./);
});
