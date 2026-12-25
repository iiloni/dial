import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { BrandLockup } from './BrandLockup';

it.each([
  ['stable', 'Dial'],
  ['preview', 'Dial Preview'],
  ['dev', 'Dial Dev'],
] as const)('names the %s channel', (channel, name) => {
  render(<BrandLockup channel={channel} />);
  expect(screen.getByRole('heading', { name })).toBeInTheDocument();
});
