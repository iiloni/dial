import { act, render, screen } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { Collapse } from './Collapse';

beforeEach(() => {
  MotionGlobalConfig.skipAnimations = true;
});
afterEach(() => {
  MotionGlobalConfig.skipAnimations = false;
});

const field = () => screen.queryByLabelText('Content');
const frame = () => field()?.closest('[data-collapse]');
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)));
const view = (open: boolean) => (
  <Collapse open={open} id="fold">
    <input aria-label="Content" />
  </Collapse>
);

it('has nothing in the page while it is closed, and nothing to reach while it closes', async () => {
  const { rerender } = render(view(false));
  expect(field()).toBeNull();

  rerender(view(true));
  expect(frame()).not.toHaveAttribute('inert');
  expect(frame()).toHaveAttribute('id', 'fold');
  await settle();
  expect(frame()).toHaveAttribute('data-collapse', 'open');

  rerender(view(false));
  expect(frame()).toHaveAttribute('inert');
  await settle();
  expect(field()).toBeNull();

  rerender(view(true));
  await settle();
  expect(frame()).toHaveAttribute('data-collapse', 'open');
});

it('opens again on its way out', async () => {
  const { rerender } = render(view(true));
  const input = field();
  expect(frame()).toHaveAttribute('data-collapse', 'open');
  rerender(view(false));
  rerender(view(true));
  await settle();
  expect(frame()).toHaveAttribute('data-collapse', 'open');
  expect(frame()).not.toHaveAttribute('inert');
  expect(field()).toBe(input);
});
