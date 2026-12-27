import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { roundTo } from '@dial/shared/engine/rounding';
import { describe, expect, it } from 'vitest';
import {
  type Color,
  contrast,
  over,
  parseColor,
  type Scheme,
  toHex,
  tokenColor,
} from './test/colors';

const read = (path: string) => readFileSync(resolve(import.meta.dirname, path), 'utf8');
const css = read('styles.css');
const branding = read('../../../docs/branding.md');

const SCHEMES = ['light', 'dark'] as const;
const color = (name: string, scheme: Scheme) => tokenColor(css, name, scheme);

/** Everything text and marks sit on, glass as it is painted (docs/branding.md, "Rules"). */
function surfaces(scheme: Scheme): Record<string, Color> {
  const page = color('background', scheme);
  const card = color('card', scheme);
  const glass = color('glass', scheme);
  return {
    'the page': page,
    'a card': card,
    'a popover': color('popover', scheme),
    'glass over the page': over(glass, page),
    'glass over a card': over(glass, card),
    '`--secondary`': color('secondary', scheme),
    '`--accent`': color('accent', scheme),
  };
}

/** The cells of the table row that starts with `first`. */
function row(first: string) {
  const line = branding.split('\n').find((each) => each.startsWith(`| ${first}`));
  if (!line) throw new Error(`docs/branding.md has no row for ${first}`);
  return line
    .split('|')
    .slice(1, -1)
    .map((cell) => cell.trim());
}

const hexes = (text: string) => text.match(/#[0-9A-F]{6}/gi) ?? [];
const numbers = (text: string) => (text.match(/\d+\.\d+/g) ?? []).map(Number);

describe('Burnished Crema', () => {
  it.each(['brand', 'brand-foreground'])('uses the approved --%s', (token) => {
    const [light, dark] = row(`\`--${token}\``).flatMap(hexes);
    expect(color(token, 'light')).toEqual(parseColor(light ?? ''));
    expect(color(token, 'dark')).toEqual(parseColor(dark ?? ''));
  });

  it.each([
    ['Lettering on `--brand`', null],
    ['`--brand` on the page', 'the page'],
    ['on a card', 'a card'],
    ['on a popover', 'a popover'],
    ['on glass over the page', 'glass over the page'],
    ['on glass over a card', 'glass over a card'],
    ['on `--secondary`', '`--secondary`'],
    ['on `--accent`', '`--accent`'],
  ])('has the contrast promised for "%s"', (first, surface) => {
    const promised = row(first).flatMap(numbers);
    SCHEMES.forEach((scheme, at) => {
      const brand = color('brand', scheme);
      const other = surface ? surfaces(scheme)[surface] : color('brand-foreground', scheme);
      if (!other) throw new Error(`No surface ${surface}`);
      expect(contrast(brand, other), scheme).toBeCloseTo(promised[at] ?? 0, 2);
      expect(contrast(brand, other), scheme).toBeGreaterThanOrEqual(4.5);
    });
  });
});

describe('status and data colors', () => {
  it.each([
    ['fresh-resting', '`--fresh-resting`'],
    ['fresh-peak', '`--fresh-peak`'],
    ['fresh-aging', '`--fresh-aging`'],
    ['fresh-frozen', '`--fresh-frozen`'],
    ['taste-balanced', 'Balanced'],
    ['taste-sour', 'Sour / Sharp'],
    ['taste-bitter', 'Bitter / Harsh'],
    ['taste-both', 'Both Sour & Bitter'],
    ['taste-watery', 'Watery'],
    ['taste-syrupy', 'Syrupy'],
  ])('--%s is as documented, and readable on every surface', (token, first) => {
    const cells = row(first);
    const documented = cells.flatMap(hexes);
    const lowest = numbers(cells.at(-1) ?? '');
    for (const [at, scheme] of SCHEMES.entries())
      measure(token, scheme, documented[at], lowest[at]);
  });

  it('--caffeine-over is as documented, and readable on every surface', () => {
    const text = branding.slice(branding.indexOf('`--caffeine-over`')).split('with')[0] ?? '';
    for (const [at, scheme] of SCHEMES.entries())
      measure('caffeine-over', scheme, hexes(text)[at], numbers(text)[at]);
  });

  function measure(token: string, scheme: Scheme, documented = '', lowest = 0) {
    const ink = color(token, scheme);
    expect(ink, `${token}, ${scheme}`).toEqual(parseColor(documented));
    const on = surfaces(scheme);
    const measured = Object.values(on).map((surface) => contrast(ink, surface));
    expect(Math.min(...measured), `${token}, ${scheme}`).toBeCloseTo(lowest, 2);
    expect(Math.min(...measured), `${token}, ${scheme}`).toBeGreaterThanOrEqual(4.5);
    // The document gives these two to one decimal.
    const usual = ['the page', 'a card'].map((surface) => contrast(ink, on[surface] as Color));
    expect(roundTo(Math.min(...usual), 1), `${token}, ${scheme}`).toBeGreaterThanOrEqual(
      scheme === 'light' ? 5.3 : 6.4,
    );
  }
});

it.each(SCHEMES)('the chosen day of a calendar stands out in %s', (scheme) => {
  const chosen = css.slice(css.indexOf('@utility glass-chosen'));
  const share = (token: string) =>
    Number(new RegExp(`var\\(--${token}\\) (\\d+)%`).exec(chosen)?.[1]) / 100;
  const ink = color('foreground', scheme);
  const sheet = color('glass-thick', scheme);
  const under = {
    ...surfaces(scheme),
    'a sheet over the page': over(sheet, color('background', scheme)),
    'a sheet over a card': over(sheet, color('card', scheme)),
  };
  for (const [name, surface] of Object.entries(under)) {
    const fill = over({ ...color('card', scheme), alpha: share('card') }, surface);
    const ring = over({ ...ink, alpha: share('foreground') }, fill);
    expect(contrast(ink, fill), `its number, on ${name}`).toBeGreaterThanOrEqual(4.5);
    expect(contrast(ring, fill), `its ring inside, on ${name}`).toBeGreaterThanOrEqual(3);
    expect(contrast(ring, surface), `its ring outside, on ${name}`).toBeGreaterThanOrEqual(3);
  }
});

describe('the neutrals', () => {
  it.each(['background', 'card'])('--%s is as documented', (token) => {
    const documented = row(`\`--${token}\``).flatMap(hexes);
    SCHEMES.forEach((scheme, at) => {
      expect(toHex(color(token, scheme))).toBe(documented[at]);
    });
  });

  it.each(SCHEMES)('text is readable on every surface in %s', (scheme) => {
    for (const [name, surface] of Object.entries(surfaces(scheme)))
      for (const token of ['foreground', 'muted-foreground', 'destructive']) {
        const measured = contrast(color(token, scheme), surface);
        expect(measured, `${token} on ${name}`).toBeGreaterThanOrEqual(4.5);
      }
  });
});
