import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { brandProblems } from './check-brand.ts';

const CHANNELS = ['stable', 'preview', 'dev'] as const;

/** Android's screen densities, as pixels to a dp. */
const DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
const ANDROID = 'apps/web/android/app/src/main/res';

/** An ICO file of PNG frames, which keep their alpha and so the tile's rounded corners. */
function ico(frames: readonly { size: number; bytes: Buffer }[]) {
  const header = Buffer.alloc(6 + frames.length * 16);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(frames.length, 4);
  let offset = header.length;
  for (const [index, { size, bytes }] of frames.entries()) {
    const entry = 6 + index * 16;
    header[entry] = size;
    header[entry + 1] = size;
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(bytes.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += bytes.length;
  }
  return Buffer.concat([header, ...frames.map(({ bytes }) => bytes)]);
}

/** Every file the app gets from the brand package, by its path in the repository. */
export async function brandAssets(root: string) {
  const source = (path: string) => readFile(join(root, 'dial-brand', path));
  // Drawn at the size it is for, from the drawing the package has for that size.
  const render = async (path: string, size: number) =>
    sharp(await source(path))
      .resize(size, size)
      .ensureAlpha()
      .png()
      .toBuffer();
  const assets = new Map<string, Buffer>();
  for (const channel of CHANNELS) {
    // Each channel has paths of its own, so that a browser's cache keeps them apart.
    const folder = `apps/web/public${channel === 'stable' ? '' : `/${channel}`}`;
    const icon = `${channel}/dial-icon-${channel}.svg`;
    const small = `${channel}/dial-icon-${channel}-small.svg`;
    const micro = `${channel}/dial-favicon-${channel}.svg`;
    const maskable = `${channel}/dial-maskable-${channel}.svg`;
    assets.set(`${folder}/favicon-mark.svg`, await source(micro));
    const frames = [16, 32, 48].map(async (size) => ({
      size,
      bytes: await render(size < 48 ? micro : small, size),
    }));
    assets.set(`${folder}/favicon.ico`, ico(await Promise.all(frames)));
    assets.set(`${folder}/pwa-192x192.png`, await render(icon, 192));
    assets.set(`${folder}/pwa-512x512.png`, await render(icon, 512));
    assets.set(`${folder}/maskable-512x512.png`, await render(maskable, 512));
    // Apple cuts the corners itself, so it gets the full square.
    assets.set(`${folder}/apple-touch-icon.png`, await render(maskable, 180));

    // Every flavor has every channel's, so that the app icon switcher can choose any of them.
    const suffix = channel === 'stable' ? '' : `_${channel}`;
    for (const [density, scale] of Object.entries(DENSITIES)) {
      // The launch screen of Android 11 and earlier. Newer ones draw the launcher icon there.
      assets.set(
        `${ANDROID}/drawable-${density}/splash${suffix}.png`,
        await render(icon, 288 * scale),
      );
      const mipmap = `${ANDROID}/mipmap-${density}/ic_launcher`;
      assets.set(`${mipmap}${suffix}.png`, await render(small, 48 * scale));
      // The package's layers have Android's safe zone in them already.
      for (const layer of ['foreground', 'background']) {
        assets.set(
          `${mipmap}_${layer}${suffix}.png`,
          await render(`${channel}/dial-adaptive-${layer}-${channel}.svg`, 108 * scale),
        );
      }
    }
  }
  for (const [density, scale] of Object.entries(DENSITIES)) {
    assets.set(
      `${ANDROID}/mipmap-${density}/ic_launcher_monochrome.png`,
      await render('shared/dial-adaptive-monochrome.svg', 108 * scale),
    );
  }
  return assets;
}

/** The files that are missing or are not what the package gives. */
export async function assetProblems(root: string) {
  const problems: string[] = [];
  for (const [path, bytes] of await brandAssets(root)) {
    const found = await readFile(join(root, path)).catch(() => null);
    if (!found) problems.push(`${path} is missing`);
    else if (!found.equals(bytes)) problems.push(`${path} is not what dial-brand/ gives`);
  }
  return problems;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = resolve(import.meta.dirname, '..');
  const args = process.argv.slice(2);
  if (args.some((arg) => arg !== '--check'))
    throw new Error('Usage: node scripts/generate-brand-assets.ts [--check]');
  const changed = brandProblems(join(root, 'dial-brand'));
  if (changed.length) throw new Error(`dial-brand/ was changed: ${changed.join(', ')}`);
  if (args.length) {
    const problems = await assetProblems(root);
    for (const problem of problems) console.error(problem);
    if (problems.length) {
      console.error('Run `pnpm brand:generate`. These files are never edited by hand.');
      process.exitCode = 1;
    } else console.log('The icons match dial-brand/.');
  } else {
    const assets = await brandAssets(root);
    for (const [path, bytes] of assets) {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), bytes);
    }
    console.log(`Generated ${assets.size} icons.`);
  }
}
