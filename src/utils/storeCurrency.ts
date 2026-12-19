/// <reference lib="es2023.intl" />

/** Keep the decimal string exact even at the safe integer limit. */
export function decimalAmount(units: number, decimals: number): `${number}` {
  if (!Number.isSafeInteger(units)) throw new Error('Expected integer minor units');
  if (decimals === 0) return `${units}`;
  const digits = String(Math.abs(units)).padStart(decimals + 1, '0');
  return `${units < 0 ? '-' : ''}${digits.slice(0, -decimals)}.${digits.slice(-decimals)}` as `${number}`;
}

export function formatStoreMoney(
  units: number,
  store: { currency: string; currencyDecimals: number },
): string {
  const { currency, currencyDecimals } = store;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: currencyDecimals,
    maximumFractionDigits: currencyDecimals,
  }).format(decimalAmount(units, currencyDecimals));
}
