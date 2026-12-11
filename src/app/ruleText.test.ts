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

  it('adds amount and date ranges', () => {
    expect(describeCriteria({ ...base, maxAmount: minor(10000) }, 'USD')).toBe(
      'Merchant contains “amazon”, up to $100.00',
    );
    expect(
      describeCriteria(
        { ...base, minAmount: minor(500), maxAmount: minor(10000), fromDate: '2026-12-01' },
        'USD',
      ),
    ).toBe('Merchant contains “amazon”, $5.00 to $100.00, from Dec 1, 2026');
  });
});
