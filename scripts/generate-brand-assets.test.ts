import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { appendFile, cp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import sharp from 'sharp';
import { assetProblems } from './generate-brand-assets.ts';

const root = resolve(import.meta.dirname, '..');
const folders = ['', 'preview/', 'dev/'].map((channel) => `apps/web/public/${channel}`);

test('the committed icons are what the brand package gives', async () => {
  assert.deepEqual(await assetProblems(root), []);
});

test('an icon that was edited or is missing is reported', async (t) => {
  // On a copy: an interrupted run must not leave the checkout changed.
  const copy = mkdtempSync(join(tmpdir(), 'dial-icons-'));
  t.after(() => rmSync(copy, { recursive: true, force: true }));
  for (const path of ['dial-brand', 'apps/web/public', 'apps/web/android/app/src/main/res'])
    await cp(join(root, path), join(copy, path), { recursive: true });
  await appendFile(join(copy, 'apps/web/public/favicon-mark.svg'), '\n');
  rmSync(join(copy, 'apps/web/public/dev/favicon.ico'));
  assert.deepEqual(await assetProblems(copy), [
    'apps/web/public/favicon-mark.svg is not what dial-brand/ gives',
    'apps/web/public/dev/favicon.ico is missing',
  ]);
});

test('each channel has artwork of its own', async () => {
  for (const file of ['favicon.ico', 'pwa-512x512.png', 'maskable-512x512.png']) {
    const images = await Promise.all(folders.map((folder) => readFile(join(root, folder, file))));
    assert.equal(new Set(images.map((bytes) => bytes.toString('base64'))).size, 3, file);
  }
});

test('each channel has launcher artwork of its own', async () => {
  const res = join(root, 'apps/web/android/app/src/main/res');
  for (const file of [
    'mipmap-xxxhdpi/ic_launcher',
    'mipmap-xxxhdpi/ic_launcher_foreground',
    'mipmap-xxxhdpi/ic_launcher_background',
    'drawable-xxxhdpi/splash',
  ]) {
    const images = await Promise.all(
      ['', '_preview', '_dev'].map((channel) => readFile(join(res, `${file}${channel}.png`))),
    );
    assert.equal(new Set(images.map((bytes) => bytes.toString('base64'))).size, 3, file);
  }
});

test('icons the platform cuts to shape have no transparent pixel', async () => {
  for (const folder of folders)
    for (const file of ['maskable-512x512.png', 'apple-touch-icon.png'])
      assert((await sharp(join(root, folder, file)).stats()).isOpaque, `${folder}${file}`);
});

test('the ICO files have a frame for each size, with transparent corners', async () => {
  for (const folder of folders) {
    const ico = await readFile(join(root, folder, 'favicon.ico'));
    assert.equal(ico.readUInt16LE(4), 3);
    for (const [index, size] of [16, 32, 48].entries()) {
      const entry = 6 + index * 16;
      const [length, offset] = [ico.readUInt32LE(entry + 8), ico.readUInt32LE(entry + 12)];
      const frame = sharp(ico.subarray(offset, offset + length));
      const { data, info } = await frame.raw().toBuffer({ resolveWithObject: true });
      assert.deepEqual([ico[entry], info.width, info.height], [size, size, size]);
      assert.equal(data[3], 0);
    }
  }
});
