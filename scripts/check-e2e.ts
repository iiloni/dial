import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import { countTests, divide, readInputs, type Share, selection } from './chosen-e2e.ts';

// What `.github/workflows/e2e.yml` checks before chosen-e2e.ts, which the other apps share, plans a
// run: that no chosen test would be left out without a word.
//
// Tests tagged @alone change the whole server, and Playwright leaves them out unless E2E_ALONE is
// set (playwright.config.ts). A name that matches one beside others would pass without it.

const suiteSchema = z.object({
  file: z.string(),
  specs: z.array(
    z.object({
      title: z.string(),
      tags: z.array(z.string()),
      tests: z.array(z.object({ status: z.string() })),
    }),
  ),
  get suites() {
    return z.array(suiteSchema).optional();
  },
});
type Suite = z.infer<typeof suiteSchema>;
const reportSchema = z.object({ suites: z.array(suiteSchema) });

/** Whether the listed tests are @alone tests. Fails if they are among others. */
export function areAlone(suites: Suite[]) {
  const all = (list: Suite[]): { name: string; alone: boolean }[] =>
    list.flatMap(({ file, specs, suites }) => [
      ...specs.map(({ title, tags }) => ({
        name: `${file}: ${title}`,
        alone: tags.includes('alone'),
      })),
      ...all(suites ?? []),
    ]);
  const tests = all(suites);
  const alone = tests.filter((test) => test.alone);
  if (alone.length && alone.length < tests.length) {
    const names = [...new Set(alone.map(({ name }) => `  ${name}`))].join('\n');
    throw new Error(
      `These tests need the server to themselves, so they can't run with the others you chose:\n${names}\nStart them in a run of their own, with "@alone" as the name, and choose the others by specs or a name that leaves these out.`,
    );
  }
  return alone.length > 0;
}

/**
 * Fails if the shares don't run every listed test as often as asked. chosen-e2e.ts counts a test
 * by the file its `describe` is written in, and `testEverySize` has its own in e2e/sizes.ts. The
 * specs that call it can then be missing from a share. Goes once foundation counts them by spec.
 */
export function requireEveryTest(suites: Suite[], shares: Share[], repeat: number) {
  const chosen = new Set(suites.map(({ file }) => file));
  const missing = [...chosen].filter((file) => {
    const runs = shares.filter(({ specs }) => specs.includes(file));
    return runs.reduce((sum, share) => sum + share.repeat, 0) !== repeat;
  });
  const idle = shares.some(({ specs }) => !specs.some((file) => chosen.has(file)));
  if (!missing.length && !idle) return;
  throw new Error(
    `This choice can't be divided without ${missing.length ? `leaving out tests of ${missing.join(', ')}` : 'a machine that has nothing to run'}, as some tests are written in a helper such as e2e/sizes.ts. Choose whole specs, without a name, on 1 machine.`,
  );
}

function main(env: Record<string, string | undefined>) {
  const { specs, name, layout, repeat, machines } = readInputs(env, existsSync);
  const args = ['exec', 'playwright', 'test', ...selection(specs, name, layout)];
  const listed = spawnSync('pnpm', [...args, '--list', '--reporter=json'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 ** 2,
    // Listing reaches no stack, but the configuration asks for one.
    env: { ...process.env, E2E_ALONE: '1', E2E_BASE_URL: 'http://localhost' },
  });
  let report: z.infer<typeof reportSchema>;
  try {
    report = reportSchema.parse(JSON.parse(listed.stdout));
  } catch {
    throw new Error(`Playwright could not list the tests.\n${listed.stdout}${listed.stderr}`);
  }
  // Without any test this says no, and the plan that follows gives the reason.
  const alone = areAlone(report.suites);
  const counts = countTests(report.suites);
  if (counts.size) requireEveryTest(report.suites, divide(counts, repeat, machines), repeat);
  console.log(alone ? 'These tests get the server to themselves.' : 'No test here needs that.');
  if (alone && env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, 'alone=1\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.env);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
