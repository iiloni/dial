import { expect, it } from 'vitest';
import { forgetAttempts, mayTryPassword } from './passwordAttempts';

it('lets an account guess five times, then makes it wait a minute after the last', () => {
  for (let guess = 0; guess < 5; guess++) expect(mayTryPassword('ada', guess * 1000)).toBe(true);
  expect(mayTryPassword('ada', 5000)).toBe(false);
  expect(mayTryPassword('bob', 5000)).toBe(true);
  // Trying meanwhile does not make the wait longer.
  expect(mayTryPassword('ada', 63_999)).toBe(false);
  expect(mayTryPassword('ada', 64_000)).toBe(true);
});

it('starts over after the right one', () => {
  for (let guess = 0; guess < 5; guess++) mayTryPassword('eve', 0);
  forgetAttempts('eve');
  expect(mayTryPassword('eve', 0)).toBe(true);
});
