import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// The app's own workflows. chosen-e2e.test.ts covers the script, which the other apps share.
const workflow = readFileSync(new URL('../.github/workflows/e2e.yml', import.meta.url), 'utf8');

test('the workflow only starts by hand, reads only, and writes no cache', () => {
  assert.match(workflow, /^on:\n {2}workflow_dispatch:\n {4}inputs:\n/m);
  assert.doesNotMatch(workflow, /^ {2}(push|pull_request|schedule|workflow_call|workflow_run)\b/m);
  assert.deepEqual(workflow.match(/^ *permissions:\n.*\n/gm), ['permissions:\n  contents: read\n']);
  assert.doesNotMatch(workflow, /secrets\.|cache-to:|^ *cache:|actions\/cache@/m);
  assert.match(workflow, /cache-binary: false/);
});

test('inputs only reach the shell through the environment', () => {
  const lines = workflow.split('\n').filter((line) => line.includes('inputs.'));
  for (const line of lines) assert.match(line, /^(run-name| {2}[A-Z]+): /, line);
});

test('no job takes a name that CI, a release or branch protection looks for', () => {
  const ci = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
  const jobs = (text: string) => {
    const body = text.slice(text.indexOf('\njobs:'));
    return [...body.matchAll(/^ {2}([\w-]+):$|^ {4}name: (.+)$/gm)].map((m) => m[1] ?? m[2]);
  };
  const taken = jobs(ci);
  assert.ok(taken.includes('check') && taken.includes('e2e (desktop)'));
  assert.ok(jobs(workflow).length >= 6);
  for (const name of jobs(workflow)) {
    assert.ok(!taken.includes(name), name);
    assert.doesNotMatch(name, /validation|checks/);
  }
});

test('each machine runs as many tests at once as CI, and an @alone test runs by itself', () => {
  const ci = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
  const workers = ci.match(/--shard=.* --workers=(\d+)$/m)?.[1];
  assert.ok(workers);
  const alone = 'needs.plan.outputs.alone';
  assert.ok(workflow.includes(`WORKERS: \${{ ${alone} && '1' || '${workers}' }}`));
  // Without it Playwright leaves these tests out, in the plan and on the machines.
  assert.ok(workflow.includes(`E2E_ALONE: \${{ steps.alone.outputs.alone }}`));
  assert.ok(workflow.includes(`E2E_ALONE: \${{ ${alone} }}`));
});

// The build is a command, so the test above, which looks for the input of an action, misses it.
test('the build of chosen E2E tests writes no cache', () => {
  const ci = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
  assert.match(ci, /--cache-to\b/);
  assert.match(workflow, /--cache-from\b/);
  assert.doesNotMatch(workflow, /--cache-to\b/);
});
