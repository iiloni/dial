/** How many decimals a currency has: 2 for the dollar, none for the yen. */
export function currencyDigits(currency: string) {
  try {
    const format = new Intl.NumberFormat(undefined, { style: 'currency', currency });
    return format.resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}

/** An amount in a currency's minor unit, as people write it: "$16.50". */
export function moneyText(cents: number, currency: string) {
  const amount = cents / 10 ** currencyDigits(currency);
  try {
    return amount.toLocaleString(undefined, { style: 'currency', currency });
  } catch {
    return `${amount} ${currency}`;
  }
}

/** The same for a field, without the currency: "16.50", with this device's decimal mark. */
export function moneyInput(cents: number, currency: string) {
  const digits = currencyDigits(currency);
  return (cents / 10 ** digits).toLocaleString(undefined, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    useGrouping: false,
    numberingSystem: 'latn',
  });
}

/**
 * What someone typed as a price, in the minor unit: "16.5", "16,50" or "1,650.00". The last mark is
 * the decimal one, unless three digits follow it, as in "1,650", which no price here has as
 * decimals. Undefined for what is no price.
 */
export function parseMoney(text: string, currency: string): number | undefined {
  const typed = text.replace(/[\s'’]/g, '');
  if (!/^\d[\d.,]*$|^[.,]\d+$/.test(typed)) return undefined;
  const mark = Math.max(typed.lastIndexOf('.'), typed.lastIndexOf(','));
  const after = typed.length - mark - 1;
  const digits = currencyDigits(currency);
  const decimal = mark >= 0 && (after !== 3 || digits === 3);
  const whole = (decimal ? typed.slice(0, mark) : typed).replace(/[.,]/g, '');
  const amount = Number(`${whole || '0'}.${decimal ? typed.slice(mark + 1) || '0' : '0'}`);
  return Math.round(amount * 10 ** digits);
}
