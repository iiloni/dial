import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { isKeyboardUp, useKeyboardTracking } from './keyboard';

const height = () => document.documentElement.style.getPropertyValue('--keyboard');

/** jsdom has no visual viewport and lays nothing out: the page is 800 px tall. */
function stubViewport(visible: number, scale = 1) {
  vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(800);
  const viewport = Object.assign(new EventTarget(), { height: visible, offsetTop: 0, scale });
  vi.stubGlobal('visualViewport', viewport);
  return viewport;
}

function focusedField() {
  const input = document.createElement('input');
  document.body.append(input);
  input.focus();
  return input;
}

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('is what the keyboard covers while a field is edited, and nothing afterwards', async () => {
  const viewport = stubViewport(800);
  const hook = renderHook(useKeyboardTracking);
  expect(height()).toBe('0px');
  const input = focusedField();
  viewport.height = 500;
  act(() => void viewport.dispatchEvent(new Event('resize')));
  expect(height()).toBe('300px');
  expect(isKeyboardUp()).toBe(true);
  await act(async () => input.blur());
  expect(height()).toBe('0px');
  expect(isKeyboardUp()).toBe(false);
  hook.unmount();
});

it('is not a pinch zoom', () => {
  stubViewport(400, 2);
  focusedField();
  const hook = renderHook(useKeyboardTracking);
  expect(height()).toBe('0px');
  hook.unmount();
});
