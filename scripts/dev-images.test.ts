import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type TestContext, test } from 'node:test';

// Stands in for Docker and a registry that fails $FAILURES times. As with the real one, both
// `pull` and `up` fetch an image that is not on the machine yet.
const docker = `#!/bin/sh
fetch() {
    [ ! -e "$STATE/present" ] || return 0
    echo try >>"$STATE/tries"
    if [ "$(wc -l <"$STATE/tries")" -le "$FAILURES" ]; then
        echo "Error response from daemon: 502 Bad Gateway" >&2
        exit "$STATUS"
    fi
    touch "$STATE/present"
}
case " $* " in
    *" pull "*) echo "$*" >>"$STATE/pulls"; fetch ;;
    *" up "*) fetch; echo started ;;
esac
`;

function up(t: TestContext, { failures = 0, status = 1, present = false }) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'dial-dev-images-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const [scripts, bin, state] = ['scripts', 'bin', 'state'].map((name) => join(dir, name));
  for (const path of [scripts, bin, state]) mkdirSync(path);
  for (const name of [
    'dev.sh',
    'memory-limit.sh',
    'turn-queue.sh',
    'worktree-processes.sh',
    'android-device.sh',
  ]) {
    copyFileSync(join(import.meta.dirname, name), join(scripts, name));
  }
  writeFileSync(join(bin, 'docker'), docker, { mode: 0o755 });
  writeFileSync(join(bin, 'sleep'), '#!/bin/sh\necho "$1" >>"$STATE/pauses"\n', { mode: 0o755 });
  writeFileSync(join(dir, '.env.worktree'), '');
  if (present) writeFileSync(join(state, 'present'), '');
  execFileSync('git', ['init', '-q', dir]);

  const run = spawnSync('bash', ['scripts/dev.sh', 'up'], {
    cwd: dir,
    encoding: 'utf8',
    env: {
      ...process.env,
      // CI repeats a failed `check` where this names the other stack.
      DIAL_STACK: 'development',
      DIAL_WORKTREE_ENV: join(dir, '.env.worktree'),
      FAILURES: String(failures),
      STATE: state,
      STATUS: String(status),
      PATH: `${bin}:${process.env.PATH}`,
    },
  });
  assert.ifError(run.error);
  const lines = (name: string) => {
    const file = join(state, name);
    return existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n') : [];
  };
  return {
    status: run.status,
    stderr: run.stderr,
    started: run.stdout.includes('started'),
    tries: lines('tries').length,
    pauses: lines('pauses').map(Number),
    pulls: lines('pulls'),
  };
}

test('up tries again when a registry fails, then starts the stack', (t) => {
  const run = up(t, { failures: 2 });
  assert.equal(run.status, 0, run.stderr);
  assert.ok(run.started);
  assert.equal(run.tries, 3);
  assert.deepEqual(run.pauses, [5, 10]);
});

test('up gives up on an image it cannot get, with the message from Docker', (t) => {
  const run = up(t, { failures: 99 });
  assert.equal(run.status, 1);
  assert.ok(!run.started);
  assert.equal(run.tries, 4);
  // A name or version that does not exist has to fail within about a minute.
  assert.ok(run.pauses.reduce((sum, pause) => sum + pause, 0) <= 40);
  assert.match(run.stderr, /502 Bad Gateway/);
});

test('up neither waits nor fetches when the images are there or nothing goes wrong', (t) => {
  const offline = up(t, { failures: 99, present: true });
  assert.equal(offline.status, 0, offline.stderr);
  assert.deepEqual([offline.tries, offline.pauses], [0, []]);
  // What makes the real Compose skip those, and leave out the app, which is built here.
  assert.match(offline.pulls.join('\n'), / pull --ignore-buildable --policy missing$/);

  const good = up(t, {});
  assert.equal(good.status, 0, good.stderr);
  assert.deepEqual([good.tries, good.pauses], [1, []]);
});

test('up stops at Ctrl+C, which Compose answers with 130', (t) => {
  const run = up(t, { failures: 99, status: 130 });
  assert.equal(run.status, 130);
  assert.deepEqual([run.tries, run.pauses], [1, []]);
});
