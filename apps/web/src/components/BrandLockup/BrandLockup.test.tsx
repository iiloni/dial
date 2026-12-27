import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { writePreference } from '@/lib/storage';
import { THEME_KEY } from '@/lib/theme';
import { BrandLockup } from './BrandLockup';

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});
afterEach(() => writePreference(THEME_KEY, 'system'));

it.each([
  ['stable', 'Dial'],
  ['preview', 'Dial Preview'],
  ['dev', 'Dial Dev'],
] as const)('names the %s channel, in its own paint', (channel, name) => {
  render(<BrandLockup channel={channel} iconSize={28} />);
  expect(screen.getByRole('img', { name }).getAttribute('src')).toContain(`-${channel}-light-`);
});

it('is drawn for the surface of the theme in use', () => {
  render(<BrandLockup channel="stable" iconSize={28} />);
  act(() => writePreference(THEME_KEY, 'dark'));
  expect(screen.getByRole('img').getAttribute('src')).toContain('-stable-dark-');
});

it('stands above the name where it is large, with the icon as tall as asked for', () => {
  render(<BrandLockup orientation="stacked" channel="preview" iconSize={96} />);
  const drawing = screen.getByRole('img', { name: 'Dial Preview' });
  expect(drawing.getAttribute('src')).toMatch(/-stacked-preview-light\.svg/);
  expect(drawing).toHaveAttribute('width', '160');
  expect(drawing).toHaveAttribute('height', '180');
});
