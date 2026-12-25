import type { Page } from './fixtures';

/**
 * Enlarges text as Android's font size does in the app, where the WebView draws every text larger
 * and leaves each length as it is (docs/android.md, "Font size"). A browser has no such setting, so
 * this rewrites the page's styles: the root's font size is larger, and all but the font sizes are
 * divided by as much. Call it before the page loads, and `setTextZoom` to change it from there.
 *
 * It is close, not exact. What an emulator shows counts.
 */
export async function zoomText(page: Page, zoom: number) {
  await page.addInitScript((zoom) => {
    const shrink = (css: string) =>
      css.replace(
        /(?<![\w.-])(\d*\.?\d+)(rem|em)\b/g,
        (_, length, unit) => `calc(${length}${unit} / var(--emulated-zoom, 1))`,
      );
    const rewrite = (css: string) =>
      // Declarations end at a semicolon, which none of ours has in a string.
      css
        .split(';')
        .map((declaration) => {
          const [, name = '', value = ''] = declaration.match(/^\s*([\w-]+)\s*:([\s\S]*)$/) ?? [];
          if (name === 'font-size') {
            if (/^\s*[\d.]+(em|%)|inherit|smaller|larger/.test(value)) return declaration;
            // A chart's label, which grows by itself: Android enlarges no text inside an SVG.
            if (/\*\s*var\(--text-zoom\)\s*\)$/.test(value)) return `${name}:${shrink(value)}`;
            return `${name}:calc((${shrink(value)}) * var(--emulated-zoom, 1))`;
          }
          // Such as `leading-6`. A line height without a unit follows the font size by itself.
          if (name === 'line-height' && /--spacing|\d(rem|px)/.test(value))
            return `${name}:calc((${shrink(value)}) * var(--emulated-zoom, 1))`;
          return name ? `${name}:${shrink(value)}` : declaration;
        })
        .join(';');
    const walk = (rules: CSSRuleList) => {
      for (const rule of rules) {
        const { style, cssRules } = rule as CSSStyleRule;
        if (style?.cssText && !(rule instanceof CSSFontFaceRule)) {
          const next = rewrite(style.cssText);
          if (next !== style.cssText) style.cssText = next;
        }
        if (cssRules) walk(cssRules);
      }
    };
    const seen = new WeakSet<CSSStyleSheet>();
    const take = () => {
      for (const sheet of document.styleSheets) {
        if (seen.has(sheet) || (sheet.href && !sheet.href.startsWith(location.origin))) continue;
        seen.add(sheet);
        walk(sheet.cssRules);
      }
    };
    new MutationObserver((changes) => {
      take();
      // The dev server writes a changed style into the element that has it.
      for (const { target } of changes)
        if (target instanceof HTMLStyleElement && target.sheet) walk(target.sheet.cssRules);
    }).observe(document, { childList: true, subtree: true });
    document.addEventListener('load', take, true);
    document.addEventListener('emulatezoom', ({ detail }: CustomEventInit<number>) => {
      document.documentElement.style.setProperty('--emulated-zoom', String(detail));
      document.documentElement.style.setProperty('font-size', `${16 * (detail ?? 1)}px`);
      dispatchEvent(new Event('resize'));
    });
    document.addEventListener('DOMContentLoaded', () =>
      document.dispatchEvent(new CustomEvent('emulatezoom', { detail: zoom })),
    );

    // Sizes set by script, such as the page title's.
    const enlarge = ({ style }: HTMLElement) => {
      if (/^[\d.]+px$/.test(style.fontSize))
        style.fontSize = `calc(${style.fontSize} * var(--emulated-zoom, 1))`;
    };
    new MutationObserver((changes) => {
      for (const { type, target, addedNodes } of changes) {
        if (type === 'attributes' && target !== document.documentElement)
          enlarge(target as HTMLElement);
        for (const node of addedNodes)
          if (node instanceof HTMLElement)
            for (const element of [node, ...node.querySelectorAll<HTMLElement>('[style]')])
              enlarge(element);
      }
    }).observe(document, { attributeFilter: ['style'], childList: true, subtree: true });
  }, zoom);
}

/** Changes how large `zoomText` draws the text of an open page, as the phone's settings do. */
export const setTextZoom = (page: Page, zoom: number) =>
  page.evaluate(
    (detail) => document.dispatchEvent(new CustomEvent('emulatezoom', { detail })),
    zoom,
  );
