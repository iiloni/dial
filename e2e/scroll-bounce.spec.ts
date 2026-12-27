import { expect, type Locator, test } from './fixtures';
import { signUp } from './helpers';

/**
 * Moves the soft keyboard over its frames as the Android app does (`lib/keyboard.ts`), with the
 * focused field kept in view while it rises. Counts the bounces of `viewport` that start
 * meanwhile and just after, and how much of the field is then hidden.
 */
function moveKeyboard(viewport: Locator, from: number, to: number) {
  return viewport.evaluate(
    async (element, { from, to }) => {
      const field = document.activeElement;
      if (!field || !element.contains(field)) throw new Error('No field has focus');
      const frame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve));
      const bounces = new Set<Animation>();
      const path: string[] = [];
      const began = await frame();
      let shown = from;
      for (let now = began; now - began < 900; now = await frame()) {
        const height = from + (to - from) * Math.min((now - began) / 285, 1);
        document.documentElement.style.setProperty('--keyboard', `${height}px`);
        if (height > shown) field.scrollIntoView({ block: 'nearest' });
        shown = height;
        path.push(`${element.scrollTop}/${element.clientHeight}/${element.scrollHeight}`);
        for (const child of element.children)
          for (const animation of child.getAnimations())
            if (animation.effect instanceof KeyframeEffect && animation.effect.composite === 'add')
              bounces.add(animation);
      }
      const inside = element.getBoundingClientRect();
      const { top, bottom } = field.getBoundingClientRect();
      const hidden = Math.max(0, inside.top - top, bottom - inside.bottom);
      return { bounces: bounces.size, hidden, path: path.join(' ') };
    },
    { from, to },
  );
}

for (const [name, size] of [
  ['a phone', { width: 360, height: 640 }],
  ['an unfolded one', { width: 750, height: 832 }],
] as const)
  test(`a sheet stays still and shows its field as the keyboard of ${name} opens`, async ({
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, 'Only a phone has a keyboard that shrinks the sheet.');
    await page.setViewportSize(size);
    await signUp(page, undefined, '/cellar');
    await page.getByRole('button', { name: 'New bag', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'New bag', exact: true });
    await sheet.getByRole('button', { name: 'More about the bag' }).click();
    // It unfolds over some frames, and this is about a sheet that has come to rest.
    await expect(sheet.locator('[data-collapse]')).toHaveAttribute('data-collapse', 'open');
    await sheet.getByRole('textbox', { name: 'Notes' }).last().focus();
    const viewport = sheet.locator('[data-slot="scroll-area-viewport"]');
    // At its end, as someone who looks for the last field leaves it.
    await viewport.evaluate((element) => element.scrollTo(0, element.scrollHeight));
    // Up, away, and up again, now from where the first time left the sheet.
    for (const [from, to] of [
      [0, 320],
      [320, 0],
      [0, 320],
    ] as const) {
      const { bounces, hidden, path } = await moveKeyboard(viewport, from, to);
      expect(bounces, `Scrolled ${path}`).toBe(0);
      if (to > 0) expect(hidden, `Scrolled ${path}`).toBeLessThan(1);
    }
  });
