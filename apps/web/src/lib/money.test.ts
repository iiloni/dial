import { expect, it } from 'vitest';
import { currencyDigits, moneyInput, moneyText, parseMoney } from './money';

it.each([
  ['16.5', 1650],
  ['16,50', 1650],
  ['16', 1600],
  ['1,650.00', 165_000],
  ['1.650,00', 165_000],
  ['1,650', 165_000],
  ['1 650', 165_000],
  ['.5', 50],
  ['16.', 1600],
  ['0', 0],
  ['19.99', 1999],
])('reads %s as a price', (typed, cents) => {
  expect(parseMoney(typed, 'USD')).toBe(cents);
});

it.each(['', 'abc', '-5', '5 USD', '.', '1e3'])('does not take %o for a price', (typed) => {
  expect(parseMoney(typed, 'USD')).toBeUndefined();
});

it('keeps to the decimals of the currency', () => {
  expect([currencyDigits('USD'), currencyDigits('JPY')]).toEqual([2, 0]);
  expect(parseMoney('2500', 'JPY')).toBe(2500);
  expect(moneyInput(2500, 'JPY')).toBe('2500');
  expect(moneyText(1650, 'USD')).toBe('$16.50');
  expect(moneyInput(165_000, 'USD')).toBe('1650.00');
});
