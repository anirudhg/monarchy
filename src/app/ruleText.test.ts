import { describe, expect, it } from 'vitest';
import { minor } from '../domain/money';
import { describeCriteria } from './ruleText';

const base = {
  field: 'merchant',
  match: 'contains',
  text: 'amazon',
  minAmount: null,
  maxAmount: null,
  fromDate: null,
  toDate: null,
} as const;

describe('describeCriteria', () => {
  it('describes the text match', () => {
    expect(describeCriteria(base, 'USD')).toBe('Merchant contains “amazon”');
    expect(describeCriteria({ ...base, field: 'description', match: 'startsWith' }, 'USD')).toBe(
      'Description starts with “amazon”',
    );
  });

  it('adds the amount and dates', () => {
    const amount = (minAmount: number | null, maxAmount: number | null) =>
      describeCriteria(
        {
          ...base,
          minAmount: minAmount === null ? null : minor(minAmount),
          maxAmount: maxAmount === null ? null : minor(maxAmount),
        },
        'USD',
      );
    expect(amount(2500, 2500)).toBe('Merchant contains “amazon”, amount is $25.00');
    expect(amount(10001, null)).toBe('Merchant contains “amazon”, amount more than $100.00');
    expect(amount(null, 9999)).toBe('Merchant contains “amazon”, amount less than $100.00');
    expect(
      describeCriteria(
        { ...base, minAmount: minor(500), maxAmount: minor(10000), fromDate: '2026-12-01' },
        'USD',
      ),
    ).toBe('Merchant contains “amazon”, amount between $5.00 and $100.00, from Dec 1, 2026');
  });

  it('says money in or out', () => {
    expect(describeCriteria({ ...base, direction: 'in' }, 'USD')).toBe(
      'Merchant contains “amazon”, money in',
    );
    expect(describeCriteria({ ...base, direction: 'out', maxAmount: minor(9999) }, 'USD')).toBe(
      'Merchant contains “amazon”, money out, amount less than $100.00',
    );
  });
});
