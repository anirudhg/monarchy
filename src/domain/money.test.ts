import { describe, expect, it } from 'vitest';
import {
  amountText,
  typedAmount,
  formatMoney,
  minor,
  minorExponent,
  negate,
  parseAmount,
  sum,
  type Minor,
} from './money';

function parsed(input: string, currency = 'USD'): Minor {
  const result = parseAmount(input, currency);
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

describe('parseAmount', () => {
  it.each([
    ['0', 0],
    ['12', 1200],
    ['12.3', 1230],
    ['12.34', 1234],
    ['.5', 50],
    ['1,234.56', 123456],
    ['1,234,567.89', 123456789],
    ['-12.34', -1234],
    ['+12.34', 1234],
    ['12.34-', -1234],
    ['(12.34)', -1234],
    ['$1,000.00', 100000],
    ['-$5.00', -500],
    ['  42.10  ', 4210],
    ['-0.00', 0],
  ])('parses %j as %d cents', (input, expected) => {
    expect(parsed(input)).toBe(expected);
  });

  it('never goes through floating point', () => {
    // 0.1 + 0.2 style traps: these are exact as strings.
    expect(parsed('0.10') + parsed('0.20')).toBe(30);
    expect(parseAmount('1.005', 'USD').ok).toBe(false);
    expect(parsed('19.99') * 3).toBe(5997);
  });

  it('respects the currency’s minor unit', () => {
    expect(parsed('1234', 'JPY')).toBe(1234);
    expect(parseAmount('12.5', 'JPY').ok).toBe(false);
    expect(parsed('1.234', 'KWD')).toBe(1234);
  });

  it.each(['', 'abc', '1.2.3', '1,23.00', '--5', '-5-', '(-5)', '12,34', '.', '-', '1e5'])(
    'rejects %j',
    (input) => {
      expect(parseAmount(input, 'USD').ok).toBe(false);
    },
  );

  it('rejects amounts beyond the safe integer range', () => {
    expect(parseAmount('900719925474099.99', 'USD').ok).toBe(false);
  });

  it('never returns negative zero', () => {
    expect(Object.is(parsed('(0.00)'), -0)).toBe(false);
  });
});

describe('arithmetic', () => {
  it('sums exactly', () => {
    expect(sum([parsed('0.10'), parsed('0.20'), parsed('-0.30')])).toBe(0);
    expect(sum([])).toBe(0);
  });

  it('negates without negative zero', () => {
    expect(negate(minor(500))).toBe(-500);
    expect(Object.is(negate(minor(0)), -0)).toBe(false);
  });

  it('refuses non-integer minor units', () => {
    expect(() => minor(1.5)).toThrow(RangeError);
    expect(() => minor(Number.MAX_SAFE_INTEGER + 1)).toThrow(RangeError);
  });
});

describe('amountText', () => {
  it('writes an amount as it’s typed, and reads back the same', () => {
    for (const [cents, text] of [
      [123456, '1234.56'],
      [-5, '-0.05'],
      [0, '0.00'],
      [100, '1.00'],
    ] as const) {
      expect(amountText(minor(cents), 'USD')).toBe(text);
      expect(parseAmount(text, 'USD')).toEqual({ ok: true, value: cents });
    }
    expect(amountText(minor(1500), 'JPY')).toBe('1500');
  });
});

describe('typedAmount', () => {
  it('fills from the right, like a cash machine: the last 2 digits are cents', () => {
    expect(typedAmount('2')).toBe(2);
    expect(typedAmount('20')).toBe(20);
    expect(typedAmount('220')).toBe(220);
    expect(typedAmount('123456')).toBe(123456);
  });

  it('reads the digits of what the field shows, so typing and deleting work on it', () => {
    // $2.20 with a 5 typed after it, then with the last character deleted.
    expect(typedAmount('$2.205')).toBe(2205);
    expect(typedAmount('$2.2')).toBe(22);
    expect(typedAmount('$1,234.56')).toBe(123456);
    expect(typedAmount('$0.05')).toBe(5);
  });

  it('is empty with no digits, and ignores leading zeros', () => {
    expect(typedAmount('')).toBeNull();
    expect(typedAmount('$')).toBeNull();
    expect(typedAmount('$0.0')).toBeNull();
    expect(typedAmount('007')).toBe(7);
  });

  it('stops at a dozen digits, so it stays a safe whole number', () => {
    expect(typedAmount('1'.repeat(20))).toBe(111111111111);
  });

  it('uses whole units for currencies without cents', () => {
    expect(typedAmount('¥1,500')).toBe(1500);
  });
});

describe('formatMoney', () => {
  it('formats with the currency’s minor digits', () => {
    expect(formatMoney(minor(123456), 'USD', { locale: 'en-US' })).toBe('$1,234.56');
    expect(formatMoney(minor(-500), 'USD', { locale: 'en-US' })).toBe('-$5.00');
    expect(formatMoney(minor(1234), 'JPY', { locale: 'en-US' })).toBe('¥1,234');
  });

  it('can drop cents for annual summaries and show signs', () => {
    expect(formatMoney(minor(123456), 'USD', { locale: 'en-US', whole: true })).toBe('$1,235');
    expect(formatMoney(minor(500), 'USD', { locale: 'en-US', signed: true })).toBe('+$5.00');
    expect(formatMoney(minor(0), 'USD', { locale: 'en-US', signed: true })).toBe('$0.00');
    expect(formatMoney(minor(50000), 'USD', { locale: 'en-US', compact: true })).toBe('$500');
    expect(formatMoney(minor(250000), 'USD', { locale: 'en-US', compact: true })).toBe('$2.5K');
    expect(formatMoney(minor(0), 'USD', { locale: 'en-US', compact: true })).toBe('$0');
  });

  it('knows minor exponents', () => {
    expect(minorExponent('USD')).toBe(2);
    expect(minorExponent('JPY')).toBe(0);
  });
});

describe('parseAmount limits (audit F2)', () => {
  it('refuses more than 100 million in one transaction, so totals stay exact', () => {
    expect(parsed('100,000,000.00')).toBe(10_000_000_000);
    expect(parseAmount('100,000,000.01', 'USD')).toEqual({
      ok: false,
      error: 'Amount too large: “100,000,000.01”',
    });
    expect(parseAmount('-50000000000000.00', 'USD').ok).toBe(false);
  });
});
