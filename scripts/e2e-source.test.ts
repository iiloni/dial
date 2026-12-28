import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  appFilesUsingEntries,
  e2eEntries,
  e2eEntryFile,
  e2eSource,
  importedPaths,
} from './e2e-source.ts';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('a build for browser tests writes each module they import at its own path', () => {
  const paths = importedPaths(`
    await import('/src/lib/brews.ts');
    await import(
      /* @vite-ignore */ '/src/components/Bar/barSettings.ts'
    );
    await import(/* @vite-ignore */ '/@id/@tanstack/some-package');
    await import('../packages/shared/src/position');
    at('/src/lib/synced/bags.ts');
    await page.route('**/src/lib/routed.ts*', abort);
  `);
  assert.deepEqual(paths, [
    '/src/lib/brews.ts',
    '/src/components/Bar/barSettings.ts',
    '/@id/@tanstack/some-package',
    '/src/lib/synced/bags.ts',
  ]);
  const entries = e2eEntries([...paths, paths[0]!]);
  assert.deepEqual(
    Object.keys(entries).map((name) => `/${e2eEntryFile({ name })}`),
    [...paths].sort(),
  );
  assert.equal(e2eEntryFile({ name: 'index' }), 'assets/[name]-[hash].js');
});

test('the app may not load a file made for the tests, which its service worker does not keep', () => {
  const [name] = Object.keys(e2eEntries(['/src/lib/brews.ts']));
  const bundle = {
    'src/lib/brews.ts': { type: 'chunk', name, imports: ['assets/brews.js'] },
    'assets/brews.js': { type: 'chunk', name: 'brews', imports: [], dynamicImports: [] },
    'assets/index.css': { type: 'asset' },
  };
  assert.deepEqual(appFilesUsingEntries(bundle), []);
  const index = { type: 'chunk', name: 'index', dynamicImports: ['src/lib/brews.ts'] };
  assert.deepEqual(appFilesUsingEntries({ ...bundle, 'assets/index.js': index }), [
    'assets/index.js',
  ]);
});

test('no module that a test imports is left out', () => {
  const found = Object.keys(e2eSource('1', '/web').rolldownOptions?.input ?? {});
  assert.ok(found.length > 20);
  for (const name of readdirSync(new URL('../e2e', import.meta.url))) {
    if (!name.endsWith('.ts')) continue;
    // A path put together at run time would not be found.
    assert.doesNotMatch(read(`e2e/${name}`), /[`"]\/(src|@id)\//, name);
    for (const path of importedPaths(read(`e2e/${name}`)))
      assert.ok(found.includes(`e2e~${path.slice(1).replaceAll('/', '~')}`), `${name}: ${path}`);
  }
});

test('only the build for browser tests gets them', () => {
  assert.deepEqual(e2eSource(undefined, '/web'), {});
  // An unset build argument is an empty string.
  assert.deepEqual(e2eSource('', '/web'), {});
  assert.match(read('Dockerfile'), /^ARG E2E_SOURCE=$/m);
  for (const path of [
    '.github/workflows/release.yml',
    'docker-compose.yml',
    'docker-compose.build.yml',
    'scripts/production-smoke.mjs',
  ]) {
    assert.doesNotMatch(read(path), /E2E_SOURCE/, path);
  }
});
