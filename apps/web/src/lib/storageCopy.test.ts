import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { keepStorageCopy } from './storageCopy';

/** The page's own script, which runs before the app. */
const restore = readFileSync('index.html', 'utf8')
  .split('<script>')
  .find((script) => script.includes('DialStorageCopy'))
  ?.split('</script>')[0];
let stop = () => {};
const copies = new Map<string, string>();
const leave = (state: string) => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state as DocumentVisibilityState);
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
};
const reopen = () => new Function(restore ?? 'throw new Error("no script")')();

beforeEach(() => {
  localStorage.clear();
  copies.clear();
  window.DialStorageCopy = {
    read: (origin) => copies.get(origin) ?? null,
    write: (origin, items) => Boolean(copies.set(origin, items)),
  };
});
afterEach(() => {
  stop();
  vi.restoreAllMocks();
  delete window.DialStorageCopy;
});

it('puts back what the app was left with when the WebView has not stored it', () => {
  stop = keepStorageCopy();
  localStorage.setItem('draft', 'old');
  leave('hidden');
  const onDisk = { ...localStorage };
  leave('visible');
  // Kept by a listener on the document, as the timer's is, in the same moment.
  document.addEventListener('visibilitychange', () => localStorage.setItem('timer', '9 s'), {
    once: true,
  });
  localStorage.removeItem('draft');
  leave('hidden');
  localStorage.clear();
  for (const [key, value] of Object.entries(onDisk)) localStorage.setItem(key, value);

  reopen();
  expect({ ...localStorage }).toEqual({ timer: '9 s', 'dial-storage-copy': '2' });
});

it('leaves a storage that has the copy and more', () => {
  stop = keepStorageCopy();
  leave('hidden');
  localStorage.setItem('draft', 'newer');
  reopen();
  expect(localStorage.getItem('draft')).toBe('newer');
});

it('leaves a storage that is newer than a copy that could not be written', () => {
  stop = keepStorageCopy();
  leave('hidden');
  if (window.DialStorageCopy) window.DialStorageCopy.write = () => false;
  localStorage.setItem('draft', 'newer');
  leave('hidden');
  reopen();
  expect(localStorage.getItem('draft')).toBe('newer');
});

it('leaves the storage where there is no copy, and in a browser', () => {
  localStorage.setItem('draft', 'mine');
  reopen();
  delete window.DialStorageCopy;
  stop = keepStorageCopy();
  leave('hidden');
  reopen();
  expect({ ...localStorage }).toEqual({ draft: 'mine' });
});
