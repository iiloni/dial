import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { brandProblems } from './check-brand.ts';

const source = resolve(import.meta.dirname, '../dial-brand');

test('the brand package is as the owner delivered it', () => {
  assert.deepEqual(brandProblems(source), []);
});

test('a changed, added or missing brand file is reported', (t) => {
  const copy = mkdtempSync(join(tmpdir(), 'dial-brand-'));
  t.after(() => rmSync(copy, { recursive: true, force: true }));
  cpSync(source, copy, { recursive: true });
  writeFileSync(join(copy, 'README.md'), 'edited');
  writeFileSync(join(copy, 'shared/extra.svg'), '<svg/>');
  rmSync(join(copy, 'stable/dial-icon-stable.svg'));
  assert.deepEqual(brandProblems(copy), [
    'README.md was changed',
    'shared/extra.svg is not in the manifest',
    'stable/dial-icon-stable.svg is missing',
  ]);
});
