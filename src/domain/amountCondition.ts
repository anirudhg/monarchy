import { minor, type Minor } from './money';

/**
 * How a rule matches the amount, as the form offers it. Saved as the rule's lowest and
 * highest amount (inclusive, by size, ignoring sign). Amounts are whole cents, so
 * "more than $100" is exactly "at least $100.01".
 */
export type AmountCondition =
  | { kind: 'any' }
  | { kind: 'is'; amount: Minor }
  | { kind: 'between'; low: Minor; high: Minor }
  | { kind: 'moreThan'; amount: Minor }
  | { kind: 'lessThan'; amount: Minor };

export type AmountRange =
  { ok: true; minAmount: Minor | null; maxAmount: Minor | null } | { ok: false; message: string };

export function amountRange(c: AmountCondition): AmountRange {
  switch (c.kind) {
    case 'any':
      return { ok: true, minAmount: null, maxAmount: null };
    case 'is':
      return { ok: true, minAmount: c.amount, maxAmount: c.amount };
    case 'between':
      if (c.low > c.high)
        return { ok: false, message: 'The first amount is more than the second.' };
      return { ok: true, minAmount: c.low, maxAmount: c.high };
    case 'moreThan':
      return { ok: true, minAmount: minor(c.amount + 1), maxAmount: null };
    case 'lessThan':
      if (c.amount <= 0) {
        return { ok: false, message: 'Less than 0 matches nothing. Enter a larger amount.' };
      }
      return { ok: true, minAmount: null, maxAmount: minor(c.amount - 1) };
  }
}

/** The choice a saved range came from (older rules read as the same thing in these terms). */
export function amountCondition(minAmount: Minor | null, maxAmount: Minor | null): AmountCondition {
  if (minAmount !== null && maxAmount !== null) {
    return minAmount === maxAmount
      ? { kind: 'is', amount: minAmount }
      : { kind: 'between', low: minAmount, high: maxAmount };
  }
  // "0 or more" matches every amount.
  if (minAmount === 0) return { kind: 'any' };
  if (minAmount !== null) return { kind: 'moreThan', amount: minor(minAmount - 1) };
  if (maxAmount !== null) {
    return maxAmount === 0
      ? { kind: 'is', amount: maxAmount }
      : { kind: 'lessThan', amount: minor(maxAmount + 1) };
  }
  return { kind: 'any' };
}
