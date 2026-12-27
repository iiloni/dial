import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type TestContext, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { areAlone } from './check-e2e.ts';
import { type PlannedShare, selection } from './chosen-e2e.ts';

const suite = (file: string, ...tags: string[][]) => ({
  file,
  specs: tags.map((each, index) => ({ title: `test ${index}`, tags: each })),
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

/** How many tests Playwright itself finds. */
async function listed(specs: string[], name: string) {
  const args = ['exec', 'playwright', 'test', ...selection(specs, name, 'desktop'), '--list'];
  const { stdout } = await promisify(execFile)('pnpm', [...args, '--reporter=list'], {
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    env: { ...process.env, E2E_BASE_URL: 'http://localhost' },
    maxBuffer: 64 * 1024 ** 2,
  });
  // The helpers they are written in count as files too, so only the tests say something.
  const total = stdout.match(/^Total: (\d+) tests? in \d+ files?$/m)?.[1];
  assert.ok(total, stdout);
  return Number(total);
}

test('tests written in a helper are never left out', { timeout: 60_000 }, async (t) => {
  const gear = 'gear.spec.ts';
  const choices: { specs: string[]; name: string; divisions: Record<string, string>[] }[] = [
    { specs: [], name: 'reach', divisions: [{}, { MACHINES: '3' }] },
    { specs: [gear], name: '', divisions: [{ MACHINES: '2' }, { MACHINES: '2', REPEAT: '4' }] },
  ];
  await Promise.all(
    choices.map(async ({ specs, name, divisions }) => {
      const choice = { SPECS: specs.map((spec) => `e2e/${spec}`).join(' '), NAME: name };
      const [all, asked, ...plans] = await Promise.all([
        listed(specs, name),
        step(t, ask, choice),
        ...divisions.map((division) => step(t, plan, { ...choice, ...division })),
      ]);
      assert.ok(!asked.failed, asked.stderr);
      assert.equal(asked.output, '');
      for (const [index, { failed, stderr, output }] of plans.entries()) {
        assert.ok(!failed, stderr);
        const repeat = Number(divisions[index].REPEAT ?? 1);
        const shares: PlannedShare[] = JSON.parse(output.replace('shares=', ''));
        const times = new Map<string, number>();
        for (const share of shares) {
          assert.ok(share.runs > 0);
          for (const spec of share.specs) times.set(spec, (times.get(spec) ?? 0) + share.repeat);
        }
        for (const [spec, count] of times) {
          assert.match(spec, /\.spec\.ts$/);
          assert.equal(count, repeat, spec);
        }
        assert.equal(
          shares.reduce((sum, { runs }) => sum + runs, 0),
          all * repeat,
        );
      }
    }),
  );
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
