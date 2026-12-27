import { fireEvent, render, screen } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PressButton } from './PressButton';

beforeEach(() => {
  MotionGlobalConfig.skipAnimations = true;
});
afterEach(() => {
  MotionGlobalConfig.skipAnimations = false;
  vi.unstubAllGlobals();
});

const button = () => screen.getByRole('button');
const down = { button: 0, pointerId: 1, clientX: 100, clientY: 100 };
const shrinks = () => vi.waitFor(() => expect(button().style.transform).toBe('scale(0.97)'));
const isWhole = () =>
  vi.waitFor(() => {
    expect(button().style.transform).toBe('none');
    expect(button()).not.toHaveAttribute('data-pressed');
  });

it('shrinks under a finger until it lifts', async () => {
  render(<PressButton>Kenya</PressButton>);
  fireEvent.pointerDown(button(), down);
  await shrinks();
  fireEvent.pointerMove(window, { ...down, clientY: 104 });
  expect(button()).toHaveAttribute('data-pressed');
  fireEvent.pointerUp(window, down);
  await isWhole();
});

it('lets go as the finger scrolls or swipes', async () => {
  render(<PressButton>Kenya</PressButton>);
  fireEvent.pointerDown(button(), down);
  await shrinks();
  fireEvent.pointerMove(window, { ...down, clientY: 112 });
  await isWhole();
  fireEvent.pointerDown(button(), down);
  await shrinks();
  fireEvent.pointerCancel(window, down);
  await isWhole();
});

it('stays as it is with reduced motion', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  render(<PressButton>Kenya</PressButton>);
  fireEvent.pointerDown(button(), down);
  expect(button()).not.toHaveAttribute('data-pressed');
});
