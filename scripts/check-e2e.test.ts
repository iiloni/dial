import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type TestContext, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { areAlone, requireEveryTest } from './check-e2e.ts';

const suite = (file: string, ...tags: string[][]) => ({
  file,
  specs: tags.map((each, index) => ({ title: `test ${index}`, tags: each, tests: [] })),
});

test('tests that need the server to themselves never run with others', () => {
  assert.equal(areAlone([]), false);
  assert.equal(areAlone([suite('a.spec.ts', [], ['api'])]), false);
  assert.equal(areAlone([suite('a.spec.ts', ['alone'], ['alone'])]), true);
  const refused = /a\.spec\.ts: test 0\n.*"@alone"/;
  assert.throws(() => areAlone([suite('a.spec.ts', ['alone'], [])]), refused);
  assert.throws(
    () =>
      areAlone([
        suite('b.spec.ts', []),
        { ...suite('a.spec.ts'), suites: [suite('a.spec.ts', ['alone'])] },
      ]),
    refused,
  );
});

test('a plan that leaves a test out, or a machine idle, is refused', () => {
  const suites = [
    suite('a.spec.ts', []),
    { ...suite('b.spec.ts'), suites: [suite('sizes.ts', [])] },
  ];
  const share = (number: number, repeat: number, ...specs: string[]) => ({ number, repeat, specs });
  const both = ['a.spec.ts', 'b.spec.ts'];
  requireEveryTest(suites, [share(1, 2, ...both), share(2, 1, ...both)], 3);
  requireEveryTest(suites, [share(1, 3, 'a.spec.ts'), share(2, 3, 'b.spec.ts', 'sizes.ts')], 3);
  const without = [share(1, 1, 'a.spec.ts', 'sizes.ts')];
  assert.throws(() => requireEveryTest(suites, without, 1), /leaving out tests of b\.spec\.ts/);
  const idle = [share(1, 1, ...both), share(2, 1, 'sizes.ts')];
  assert.throws(() => requireEveryTest(suites, idle, 1), /nothing to run/);
});

/** Runs a step of the workflow's plan against the real specs, as GitHub does. */
async function step(t: TestContext, script: string, env: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'dial-check-e2e-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const output = join(dir, 'output');
  writeFileSync(output, '');
  const { E2E_ALONE: _, GITHUB_STEP_SUMMARY: __, ...rest } = process.env;
  const options = {
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    env: { ...rest, LAYOUT: 'desktop', REPEAT: '1', MACHINES: '1', GITHUB_OUTPUT: output, ...env },
  };
  return new Promise<{ failed: boolean; stderr: string; output: string }>((resolve) => {
    execFile('node', script.split(' '), options, (error, _stdout, stderr) =>
      resolve({ failed: error !== null, stderr, output: readFileSync(output, 'utf8') }),
    );
  });
}

const ask = 'scripts/check-e2e.ts';
const plan = 'scripts/chosen-e2e.ts plan';
const restore = 'e2e/restore.spec.ts';

test('the restore test is planned by itself', { timeout: 60_000 }, async (t) => {
  const [bySpec, byName, planned] = await Promise.all([
    step(t, ask, { SPECS: restore }),
    step(t, ask, { NAME: '@alone' }),
    step(t, plan, { SPECS: restore, E2E_ALONE: '1' }),
  ]);
  for (const { stderr, output } of [bySpec, byName]) assert.equal(output, 'alone=1\n', stderr);
  assert.match(planned.output, /"specs":\["restore\.spec\.ts"\]/, planned.stderr);
});

test('the restore test is refused beside others', { timeout: 60_000 }, async (t) => {
  const results = await Promise.all([
    step(t, ask, { SPECS: `${restore} e2e/app.spec.ts` }),
    // Matches tests in many files.
    step(t, ask, { NAME: 'e' }),
  ]);
  for (const { failed, stderr, output } of results) {
    assert.ok(failed);
    assert.equal(output, '');
    assert.match(stderr, /restore\.spec\.ts: after a restore/);
  }
});

test('tests written in a helper are never left out', { timeout: 60_000 }, async (t) => {
  const gear = 'e2e/gear.spec.ts';
  const [byName, idle, whole] = await Promise.all([
    step(t, ask, { NAME: 'reach' }),
    step(t, ask, { SPECS: gear, MACHINES: '2' }),
    step(t, ask, { SPECS: gear, MACHINES: '2', REPEAT: '4' }),
  ]);
  assert.ok(byName.failed);
  assert.match(byName.stderr, /leaving out tests of .*gear\.spec\.ts/);
  assert.ok(idle.failed);
  assert.match(idle.stderr, /nothing to run/);
  assert.ok(!whole.failed, whole.stderr);
});

test('other tests are planned as usual', { timeout: 60_000 }, async (t) => {
  // The restore test has no phone layout, so there the plan finds nothing.
  const phone = { SPECS: restore, LAYOUT: 'android' };
  const [others, onPhone, planned] = await Promise.all([
    step(t, ask, { SPECS: 'e2e/app.spec.ts' }),
    step(t, ask, phone),
    step(t, plan, phone),
  ]);
  for (const { failed, stderr, output } of [others, onPhone]) {
    assert.ok(!failed, stderr);
    assert.equal(output, '');
  }
  assert.ok(planned.failed);
  assert.match(planned.stderr, /Nothing to run/);
});
