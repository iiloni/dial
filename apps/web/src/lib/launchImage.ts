import { useEffect } from 'react';
import { type ThemePreference, useThemePreference } from './theme';

/**
 * What an iPhone shows while the installed app opens. It takes nothing from the manifest and is
 * white without an image made for exactly its screen, so Safari's tab draws one here, in the
 * page's own color: iOS keeps it when the app is added to the Home Screen.
 */

type Screen = { width: number; height: number; ratio: number };

/** An iPhone Duo's two screens. Added while folded, it has to open unfolded too (e2e/devices.ts). */
const DUO: Screen[] = [
  { width: 466, height: 678, ratio: 3 },
  { width: 669, height: 951, ratio: 3 },
];

const CRC = Uint32Array.from({ length: 256 }, (_, byte) => {
  let crc = byte;
  for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  return crc;
});

function chunk(type: string, data: Uint8Array) {
  const bytes = new Uint8Array(data.length + 12);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, data.length);
  for (let index = 0; index < 4; index++) bytes[4 + index] = type.charCodeAt(index);
  bytes.set(data, 8);
  let crc = ~0;
  for (const byte of bytes.subarray(4, -4)) crc = CRC[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  view.setUint32(bytes.length - 4, ~crc);
  return bytes;
}

/** A PNG of one `#rrggbb`. About 1 KB for a whole screen, where a canvas gives 100. */
export async function flatPng(width: number, height: number, color: string) {
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  // One bit a pixel, from a palette.
  header.set([1, 3], 8);
  const palette = Uint8Array.from([1, 3, 5], (at) => Number.parseInt(color.slice(at, at + 2), 16));
  // Every pixel is the palette's first color, and every row starts with "no filter", also 0.
  const rows = new Uint8Array((Math.ceil(width / 8) + 1) * height);
  const deflated = new Blob([rows]).stream().pipeThrough(new CompressionStream('deflate'));
  const parts = [
    Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a),
    chunk('IHDR', header),
    chunk('PLTE', palette),
    chunk('IDAT', new Uint8Array(await new Response(deflated).arrayBuffer())),
    chunk('IEND', new Uint8Array()),
  ];
  const png = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    png.set(part, offset);
    offset += part.length;
  }
  return png;
}

/** The links for one theme: upright and sideways on each screen, and for `system` in each scheme. */
async function launchImages(preference: ThemePreference, screens: Screen[]) {
  const links: HTMLLinkElement[] = [];
  const schemes = preference === 'system' ? (['light', 'dark'] as const) : [preference];
  for (const scheme of schemes) {
    // The page's color in this scheme, which the bars have too.
    const color = document.querySelector<HTMLMetaElement>(
      `meta[name="theme-color"][data-scheme="${scheme}"]`,
    )?.content;
    if (!color) continue;
    for (const { width, height, ratio } of screens) {
      for (const orientation of ['portrait', 'landscape']) {
        const size = [Math.round(width * ratio), Math.round(height * ratio)] as const;
        const [across, down] = orientation === 'portrait' ? size : [size[1], size[0]];
        const link = document.createElement('link');
        link.rel = 'apple-touch-startup-image';
        link.media = [
          `(device-width: ${width}px)`,
          `(device-height: ${height}px)`,
          `(-webkit-device-pixel-ratio: ${ratio})`,
          `(orientation: ${orientation})`,
          ...(preference === 'system' ? [`(prefers-color-scheme: ${scheme})`] : []),
        ].join(' and ');
        const png = await flatPng(across, down, color);
        link.href = `data:image/png;base64,${btoa(String.fromCharCode(...png))}`;
        links.push(link);
      }
    }
  }
  return links;
}

/** The screens to draw for: this one, which iOS always gives upright, and the Duo's. */
function launchScreens(): Screen[] {
  const sides = [window.screen.width, window.screen.height];
  const own = {
    width: Math.min(...sides),
    height: Math.max(...sides),
    ratio: window.devicePixelRatio,
  };
  const isOwn = ({ width, height }: Screen) => width === own.width && height === own.height;
  return [own, ...DUO.filter((screen) => !isOwn(screen))];
}

/** Keeps the launch images on the chosen theme, for when the app is added to the Home Screen. */
export function useLaunchImages() {
  const [preference] = useThemePreference();
  useEffect(() => {
    // Only iOS has `standalone`, and it is false in a tab. The installed app keeps what it has.
    const { standalone } = navigator as Navigator & { standalone?: boolean };
    if (standalone !== false || typeof CompressionStream === 'undefined') return;
    let stopped = false;
    void launchImages(preference, launchScreens()).then(
      (links) => {
        if (stopped) return;
        for (const old of document.querySelectorAll('link[rel="apple-touch-startup-image"]'))
          old.remove();
        document.head.append(...links);
      },
      // Without them the launch is only white.
      () => {},
    );
    return () => {
      stopped = true;
    };
  }, [preference]);
}
