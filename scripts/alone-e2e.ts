import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import { readInputs, selection } from './chosen-e2e.ts';

// Tests tagged @alone change the whole server, and Playwright leaves them out unless E2E_ALONE is
// set (playwright.config.ts). `.github/workflows/e2e.yml` asks this first whether the chosen tests
// are such tests. Otherwise a name that matches one beside others would pass without it.
// The rest of that workflow's logic is in chosen-e2e.ts, which the other apps share.

const suiteSchema = z.object({
  file: z.string(),
  specs: z.array(
    z.object({ title: z.string(), tags: z.array(z.string()), tests: z.array(z.unknown()) }),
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

function main(env: Record<string, string | undefined>) {
  const { specs, name, layout } = readInputs(env, existsSync);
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
