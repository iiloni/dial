import { afterEach, expect, it, vi } from 'vitest';
import page from '../../index.html?raw';

const script = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)]
  .map((match) => match[1] ?? '')
  .find((source) => source.includes('nativePromise'));
const run = () => new Function(script ?? 'throw new Error("No script")')();

afterEach(() => {
  vi.unstubAllGlobals();
});

it('spends a page’s first native call, whose answer Android may lose, before the app loads', () => {
  expect(page.indexOf('nativePromise')).toBeLessThan(page.indexOf('type="module"'));
  const nativePromise = vi.fn(() => new Promise(() => {}));
  vi.stubGlobal('Capacitor', { nativePromise });
  run();
  expect(nativePromise).toHaveBeenCalledExactlyOnceWith('App', 'getInfo', {});
});

it('does nothing in a browser', () => {
  vi.stubGlobal('Capacitor', undefined);
  expect(run).not.toThrow();
});
