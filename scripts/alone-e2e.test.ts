import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type TestContext, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { areAlone } from './alone-e2e.ts';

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

/** Runs a step of the workflow's plan against the real specs, as GitHub does. */
async function step(t: TestContext, script: string, env: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'dial-alone-e2e-'));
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

const ask = 'scripts/alone-e2e.ts';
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
