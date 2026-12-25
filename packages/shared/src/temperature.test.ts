import { expect, it } from 'vitest';
import { fromCelsius, toCelsius } from './temperature';

it('leaves °C as it is stored', () => {
  expect(fromCelsius(93.5, 'c')).toBe(93.5);
  expect(toCelsius(93.5, 'c')).toBe(93.5);
});

it('shows whole °F', () => {
  expect(fromCelsius(93, 'f')).toBe(199);
  expect(fromCelsius(0, 'f')).toBe(32);
  expect(fromCelsius(100, 'f')).toBe(212);
});

it('gives every whole °F back after storing it', () => {
  for (let fahrenheit = 32; fahrenheit <= 212; fahrenheit++) {
    const celsius = toCelsius(fahrenheit, 'f');
    expect(celsius).toBeGreaterThanOrEqual(0);
    expect(celsius).toBeLessThanOrEqual(100);
    expect(fromCelsius(celsius, 'f')).toBe(fahrenheit);
  }
});
