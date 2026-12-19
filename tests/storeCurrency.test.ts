import { decimalAmount, formatStoreMoney } from '@/utils/storeCurrency';
import { centsToAssetAmount } from '@/utils/money';
import { buildCheckoutMemo } from '@/utils/memo';

describe('store minor units', () => {
  it.each([
    [0, '1234', '1234.0000000'],
    [2, '12.34', '12.3400000'],
    [3, '1.234', '1.2340000'],
  ] as const)('uses %i decimals in the memo and payment', (decimals, display, amount) => {
    expect(centsToAssetAmount(1234, '1', decimals)).toBe(amount);
    const memo = buildCheckoutMemo({
      merchantName: 'Shop',
      totalCents: 1234,
      reference: 'A',
      decimals,
    });
    expect(memo).toContain(' ' + display + ' ');
  });
});

it('formats receipts and settlements with the configured precision', () => {
  expect(formatStoreMoney(1234, { currency: 'JPY', currencyDecimals: 0 })).toBe('¥1,234');
  expect(formatStoreMoney(1234, { currency: 'USD', currencyDecimals: 2 })).toBe('$12.34');
  expect(formatStoreMoney(1234, { currency: 'KWD', currencyDecimals: 3 })).toMatch(/KWD\s1\.234/);
  expect(formatStoreMoney(1234, { currency: 'USD', currencyDecimals: 3 })).toBe('$1.234');
  expect(decimalAmount(-5, 3)).toBe('-0.005');
  expect(decimalAmount(Number.MAX_SAFE_INTEGER, 3)).toBe('9007199254740.991');
});

it('rounds up once at the stroop boundary', () => {
  expect(centsToAssetAmount(1, '3', 0)).toBe('0.3333334');
  expect(centsToAssetAmount(1, '3', 3)).toBe('0.0003334');
  expect(centsToAssetAmount(1, '3', 7)).toBe('0.0000001');
});
