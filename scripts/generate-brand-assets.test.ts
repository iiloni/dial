import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { appendFile, cp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import sharp from 'sharp';
import { assetProblems, generateAssets } from './generate-brand-assets.ts';

const root = resolve(import.meta.dirname, '..');
const folders = ['', 'preview/', 'dev/'].map((channel) => `apps/web/public/${channel}`);

test('the committed icons are what the brand package gives', async () => {
  assert.deepEqual(await assetProblems(root), []);
});

test('a file that was edited, is missing or is left over is reported, and put right', async (t) => {
  // On a copy: an interrupted run must not leave the checkout changed.
  const copy = mkdtempSync(join(tmpdir(), 'dial-icons-'));
  t.after(() => rmSync(copy, { recursive: true, force: true }));
  for (const path of ['dial-brand', 'favicon.ico', 'apps/web/public', 'apps/web/android/app/src'])
    await cp(join(root, path), join(copy, path), { recursive: true });
  const res = 'apps/web/android/app/src/main/res';
  await appendFile(join(copy, 'apps/web/public/favicon-mark.svg'), '\n');
  rmSync(join(copy, 'apps/web/public/dev/favicon.ico'));
  await appendFile(join(copy, `${res}/values/brand_colors.xml`), '\n');
  await cp(join(copy, 'apps/web/public/pwa-192x192.png'), join(copy, 'apps/web/public/old.png'));
  // A flavor's own launcher icon would hide the one the switcher chose.
  const overlay = 'apps/web/android/app/src/dev/res/mipmap-hdpi/ic_launcher.png';
  await cp(join(copy, `${res}/mipmap-hdpi/ic_launcher.png`), join(copy, overlay));
  // One level apart is a processor's rounding, two is an edit.
  const shift = async (path: string, by: number) => {
    const { data, info } = await sharp(await readFile(join(copy, path)))
      .raw()
      .toBuffer({ resolveWithObject: true });
    const middle = (Math.floor(info.height / 2) * info.width + info.width / 2) * info.channels;
    data[middle] = data[middle]! > 127 ? data[middle]! - by : data[middle]! + by;
    const { width, height, channels } = info;
    const png = await sharp(data, { raw: { width, height, channels } }).png().toBuffer();
    await writeFile(join(copy, path), png);
  };
  await shift('apps/web/public/maskable-512x512.png', 1);
  await shift('apps/web/public/pwa-512x512.png', 2);

  const wrong = [
    'apps/web/public/favicon-mark.svg is not what dial-brand/ gives',
    'apps/web/public/pwa-512x512.png is not what dial-brand/ gives',
    'apps/web/public/dev/favicon.ico is missing',
    `${res}/values/brand_colors.xml is not what dial-brand/ gives`,
    `${overlay} does not come from dial-brand/`,
    'apps/web/public/old.png does not come from dial-brand/',
  ];
  assert.deepEqual(await assetProblems(copy), wrong);
  const { changed } = await generateAssets(copy);
  assert.deepEqual(
    changed,
    wrong.map((problem) => problem.split(' ')[0]),
  );
  assert.deepEqual(await assetProblems(copy), []);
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

test('launcher artwork stays in the circle that every mask leaves whole', async () => {
  // Android promises 66 of the layer's 108 dp, and an installed web app 80% of its icon.
  const res = 'apps/web/android/app/src/main/res/mipmap-xxxhdpi/ic_launcher';
  const layers = ['_foreground', '_foreground_preview', '_foreground_dev', '_monochrome'];
  for (const layer of layers) {
    const image = sharp(join(root, `${res}${layer}.png`));
    const { data, info } = await image.raw().toBuffer({ resolveWithObject: true });
    const center = info.width / 2;
    let painted = 0;
    for (let y = 0; y < info.height; y++) {
      for (let x = 0; x < info.width; x++) {
        // The soft shadow may fade out past it.
        if (data[(y * info.width + x) * info.channels + 3]! < 128) continue;
        painted++;
        const distance = Math.hypot(x + 0.5 - center, y + 0.5 - center);
        assert(distance < (info.width * 33) / 108, `${layer} at ${x},${y}`);
      }
    }
    assert(painted > 1000, layer);
  }
});
