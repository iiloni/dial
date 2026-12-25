import { globSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { z } from 'zod';
import { brandProblems } from './check-brand.ts';

const CHANNELS = ['stable', 'preview', 'dev'] as const;

/** Android's screen densities, as pixels to a dp. */
const DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
const ANDROID = 'apps/web/android/app/src/main/res';

/**
 * Where only generated artwork belongs, so that a file the package no longer gives is noticed. A
 * launcher icon in a flavor's own folder would replace Stable's in that flavor.
 */
const OWNED = [
  'apps/web/public/**/*.{ico,png,svg}',
  'apps/web/android/app/src/*/res/mipmap*/*.{png,xml,webp}',
  'apps/web/android/app/src/*/res/drawable*/splash*.{png,xml,webp}',
];

/**
 * The part of each icon's paint that glows behind it on Android's launch screen. Dev's lightest
 * one would hardly show on the light page.
 */
const GLOWS = { stable: 'backgroundStart', preview: 'backgroundStart', dev: 'backgroundMid' };
const tokensSchema = z.object({
  palette: z.record(z.string(), z.object({ hex: z.string().regex(/^#[0-9A-F]{6}$/) })),
});

const xml = (body: string) =>
  Buffer.from(
    `<?xml version="1.0" encoding="utf-8"?>\n<!-- From dial-brand/, by pnpm brand:generate. -->\n${body}\n`,
  );

function adaptiveIcon(suffix: string, themed: boolean) {
  const layers = [
    `<background android:drawable="@mipmap/ic_launcher_background${suffix}" />`,
    `<foreground android:drawable="@mipmap/ic_launcher_foreground${suffix}" />`,
    // Android 13's themed icons.
    ...(themed ? ['<monochrome android:drawable="@mipmap/ic_launcher_monochrome" />'] : []),
  ];
  return xml(
    [
      '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">',
      ...layers.map((layer) => `    ${layer}`),
      '</adaptive-icon>',
    ].join('\n'),
  );
}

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
  const glows: string[] = [];
  for (const channel of CHANNELS) {
    // Each channel has paths of its own, so that a browser's cache keeps them apart.
    const folder = `apps/web/public${channel === 'stable' ? '' : `/${channel}`}`;
    const icon = `${channel}/dial-icon-${channel}.svg`;
    const small = `${channel}/dial-icon-${channel}-small.svg`;
    const micro = `${channel}/dial-favicon-${channel}.svg`;
    const maskable = `${channel}/dial-maskable-${channel}.svg`;
    // The app shows this one itself, at any size.
    assets.set(`${folder}/icon.svg`, await source(icon));
    assets.set(`${folder}/favicon-mark.svg`, await source(micro));
    const frames = [16, 32, 48].map(async (size) => ({
      size,
      bytes: await render(size < 48 ? micro : small, size),
    }));
    const favicon = ico(await Promise.all(frames));
    assets.set(`${folder}/favicon.ico`, favicon);
    // Tools that list repositories look for the product's icon at the root.
    if (channel === 'stable') assets.set('favicon.ico', favicon);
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
    for (const version of [26, 33]) {
      assets.set(
        `${ANDROID}/mipmap-anydpi-v${version}/ic_launcher${suffix}.xml`,
        adaptiveIcon(suffix, version >= 33),
      );
    }
    const tokens = JSON.parse(`${await source(`${channel}/dial-${channel}-tokens.json`)}`);
    const glow = tokensSchema.parse(tokens).palette[GLOWS[channel]];
    if (!glow) throw new Error(`The ${channel} tokens have no ${GLOWS[channel]}.`);
    const name = `${channel[0]!.toUpperCase()}${channel.slice(1)}`;
    glows.push(`    <color name="splashGlow${name}">${glow.hex}</color>`);
  }
  assets.set(
    `${ANDROID}/values/brand_colors.xml`,
    xml(['<resources>', ...glows, '</resources>'].join('\n')),
  );
  for (const [density, scale] of Object.entries(DENSITIES)) {
    assets.set(
      `${ANDROID}/mipmap-${density}/ic_launcher_monochrome.png`,
      await render('shared/dial-adaptive-monochrome.svg', 108 * scale),
    );
  }
  return assets;
}

/** The PNG images in a file: an ICO's frames, or the file itself. */
function images(path: string, bytes: Buffer) {
  if (!path.endsWith('.ico')) return [bytes];
  return Array.from({ length: bytes.readUInt16LE(4) }, (_, index) => {
    const entry = 6 + index * 16;
    const offset = bytes.readUInt32LE(entry + 12);
    return bytes.subarray(offset, offset + bytes.readUInt32LE(entry + 8));
  });
}

/**
 * Whether a file is what the package gives. Processors round differently: of these icons, arm64
 * draws one pixel one level darker than x64. So images may differ by one level, which nobody sees.
 */
async function matches(path: string, found: Buffer, expected: Buffer) {
  if (found.equals(expected)) return true;
  if (!/\.(png|ico)$/.test(path)) return false;
  try {
    const [before, after] = [images(path, found), images(path, expected)];
    if (before.length !== after.length) return false;
    for (const [index, image] of after.entries()) {
      const [a, b] = await Promise.all(
        [before[index]!, image].map((png) =>
          sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true }),
        ),
      );
      if (a!.info.width !== b!.info.width || a!.info.height !== b!.info.height) return false;
      if (a!.data.some((level, at) => Math.abs(level - b!.data[at]!) > 1)) return false;
    }
    return true;
  } catch {
    // Not an image at all.
    return false;
  }
}

/** What is wrong with the generated files, by path. */
async function compare(root: string) {
  const assets = await brandAssets(root);
  const wrong = new Map<string, 'missing' | 'different' | 'unknown'>();
  for (const [path, bytes] of assets) {
    const found = await readFile(join(root, path)).catch(() => null);
    if (!found) wrong.set(path, 'missing');
    else if (!(await matches(path, found, bytes))) wrong.set(path, 'different');
  }
  for (const path of globSync(OWNED, { cwd: root }).sort())
    if (!assets.has(path)) wrong.set(path, 'unknown');
  return { assets, wrong };
}

const PROBLEMS = {
  missing: 'is missing',
  different: 'is not what dial-brand/ gives',
  unknown: 'does not come from dial-brand/',
};

/** The files that are missing, changed or left over. */
export async function assetProblems(root: string) {
  return [...(await compare(root)).wrong].map(([path, problem]) => `${path} ${PROBLEMS[problem]}`);
}

/** Writes what differs and removes what is left over, and says which files those were. */
export async function generateAssets(root: string) {
  const { assets, wrong } = await compare(root);
  for (const [path, problem] of wrong) {
    const file = join(root, path);
    if (problem === 'unknown') {
      await rm(file);
      continue;
    }
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, assets.get(path)!);
  }
  return { total: assets.size, changed: [...wrong.keys()] };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = resolve(import.meta.dirname, '..');
  const args = process.argv.slice(2);
  if (args.some((arg) => arg !== '--check'))
    throw new Error('Usage: node scripts/generate-brand-assets.ts [--check]');
  const sources = brandProblems(join(root, 'dial-brand'));
  if (sources.length) {
    for (const problem of sources) console.error(`dial-brand/${problem}`);
    console.error("dial-brand/ is the owner's package, never edited by hand (docs/branding.md).");
    process.exitCode = 1;
  } else if (args.length) {
    const problems = await assetProblems(root);
    for (const problem of problems) console.error(problem);
    if (problems.length) {
      console.error('Run `pnpm brand:generate`. These files are never edited by hand.');
      process.exitCode = 1;
    } else console.log('dial-brand/ is as delivered, and the generated files match it.');
  } else {
    const { total, changed } = await generateAssets(root);
    for (const path of changed) console.log(path);
    console.log(`${changed.length} of ${total} files changed.`);
  }
}
