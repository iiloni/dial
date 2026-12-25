import type { Page } from './fixtures';

/**
 * Enlarges text as Android's font size does in the app, where the WebView draws every text larger
 * and leaves each length as it is (docs/android.md, "Font size"). A browser has no such setting, so
 * this rewrites the page's styles: the root's font size is larger, and all but the font sizes are
 * divided by as much. Call it before the page loads.
 *
 * It is close, not exact. What an emulator shows counts.
 */
export async function zoomText(page: Page, zoom: number) {
  await page.addInitScript((zoom) => {
    const shrink = (css: string) =>
      css.replace(
        /(?<![\w.-])(\d*\.?\d+)(rem|em)\b/g,
        (_, n, unit) => `${Number(n) / zoom}${unit}`,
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
            return `${name}:calc((${shrink(value)}) * ${zoom})`;
          }
          // Such as `leading-6`. A line height without a unit follows the font size by itself.
          if (name === 'line-height' && /--spacing|\d(rem|px)/.test(value))
            return `${name}:calc((${shrink(value)}) * ${zoom})`;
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
    document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.setProperty('font-size', `${16 * zoom}px`);
      dispatchEvent(new Event('resize'));
    });

    // Sizes set by script, such as the page title's.
    const enlarge = ({ style }: HTMLElement) => {
      if (/^[\d.]+px$/.test(style.fontSize)) style.fontSize = `calc(${style.fontSize} * ${zoom})`;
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
