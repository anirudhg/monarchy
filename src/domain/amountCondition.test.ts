import { describe, expect, it } from 'vitest';
import { amountCondition, amountRange } from './amountCondition';
import { minor } from './money';

const range = (minAmount: number | null, maxAmount: number | null) => ({
  minAmount: minAmount === null ? null : minor(minAmount),
  maxAmount: maxAmount === null ? null : minor(maxAmount),
});

describe('amountRange', () => {
  it('turns each choice into the lowest and highest amount, in whole cents', () => {
    expect(amountRange({ kind: 'any' })).toEqual({ ok: true, ...range(null, null) });
    expect(amountRange({ kind: 'is', amount: minor(2500) })).toEqual({
      ok: true,
      ...range(2500, 2500),
    });
    expect(amountRange({ kind: 'between', low: minor(1000), high: minor(2000) })).toEqual({
      ok: true,
      ...range(1000, 2000),
    });
    // "More than $100" is "at least $100.01": exact, since amounts are whole cents.
    expect(amountRange({ kind: 'moreThan', amount: minor(10000) })).toEqual({
      ok: true,
      ...range(10001, null),
    });
    expect(amountRange({ kind: 'lessThan', amount: minor(5000) })).toEqual({
      ok: true,
      ...range(null, 4999),
    });
  });

  it('refuses choices that can match nothing', () => {
    expect(amountRange({ kind: 'lessThan', amount: minor(0) })).toEqual({
      ok: false,
      message: 'Less than 0 matches nothing. Enter a larger amount.',
    });
    expect(amountRange({ kind: 'between', low: minor(2000), high: minor(1000) })).toEqual({
      ok: false,
      message: 'The first amount is more than the second.',
    });
  });
});

describe('amountCondition', () => {
  it('reads a saved range back as the choice that made it', () => {
    for (const choice of [
      { kind: 'any' },
      { kind: 'is', amount: minor(2500) },
      { kind: 'between', low: minor(1000), high: minor(2000) },
      { kind: 'moreThan', amount: minor(10000) },
      { kind: 'lessThan', amount: minor(5000) },
    ] as const) {
      const saved = amountRange(choice);
      if (!saved.ok) throw new Error('unexpected');
      expect(amountCondition(saved.minAmount, saved.maxAmount)).toEqual(choice);
    }
  });

  it('reads rules saved before these choices existed', () => {
    // "$5.00 or more" was inclusive: it's the same as "more than $4.99".
    expect(amountCondition(minor(500), null)).toEqual({ kind: 'moreThan', amount: minor(499) });
    // "$0 or more" is any amount; "up to $0" can only be read as "is $0".
    expect(amountCondition(minor(0), null)).toEqual({ kind: 'any' });
    expect(amountCondition(null, minor(0))).toEqual({ kind: 'is', amount: minor(0) });
  });
});
