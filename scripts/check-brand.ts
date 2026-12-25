import { createHash } from 'node:crypto';
import { globSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';

const MANIFEST = 'package-manifest.json';
const manifestSchema = z.object({
  entries: z
    .array(z.object({ path: z.string(), bytes: z.number(), sha256: z.string() }))
    .nonempty(),
});

/** How a brand package differs from its manifest, which lists every file but itself. */
export function brandProblems(directory: string) {
  const { entries } = manifestSchema.parse(
    JSON.parse(readFileSync(join(directory, MANIFEST), 'utf8')),
  );
  const listed = new Map(entries.map((entry) => [entry.path, entry]));
  const present = globSync('**', { cwd: directory })
    .filter((path) => path !== MANIFEST && statSync(join(directory, path)).isFile())
    .sort();
  const problems = present.flatMap((path) => {
    const entry = listed.get(path);
    if (!entry) return [`${path} is not in the manifest`];
    const content = readFileSync(join(directory, path));
    const sha256 = createHash('sha256').update(content).digest('hex');
    return content.length === entry.bytes && sha256 === entry.sha256 ? [] : [`${path} was changed`];
  });
  const missing = [...listed.keys()].filter((path) => !present.includes(path));
  return [...problems, ...missing.map((path) => `${path} is missing`)];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const problems = brandProblems(resolve(import.meta.dirname, '../dial-brand'));
  for (const problem of problems) console.error(`dial-brand/${problem}`);
  if (problems.length) {
    console.error(
      "dial-brand/ is the owner's package and is never edited by hand (docs/branding.md).",
    );
    process.exitCode = 1;
  } else {
    console.log('dial-brand/ matches its manifest.');
  }
}
