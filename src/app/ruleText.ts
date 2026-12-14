import type { RuleCriteria } from '../domain/model';
import { amountCondition } from '../domain/amountCondition';
import { formatMoney, type CurrencyCode, type Minor } from '../domain/money';
import { formatDate } from './format';

export const FIELD_LABEL = { merchant: 'Merchant', description: 'Description' } as const;
export const DIRECTION_LABEL = { in: 'Money in', out: 'Money out' } as const;
export const MATCH_LABEL = {
  contains: 'contains',
  startsWith: 'starts with',
  endsWith: 'ends with',
} as const;

/** "Merchant contains “amazon”, money out, amount less than $100.00, from Dec 1, 2026" */
export function describeCriteria(c: RuleCriteria, currency: CurrencyCode): string {
  const parts = [`${FIELD_LABEL[c.field]} ${MATCH_LABEL[c.match]} “${c.text}”`];
  if (c.direction) parts.push(DIRECTION_LABEL[c.direction].toLowerCase());
  const money = (m: Minor) => formatMoney(m, currency);
  const amount = amountCondition(c.minAmount, c.maxAmount);
  switch (amount.kind) {
    case 'any':
      break;
    case 'is':
      parts.push(`amount is ${money(amount.amount)}`);
      break;
    case 'between':
      parts.push(`amount between ${money(amount.low)} and ${money(amount.high)}`);
      break;
    case 'moreThan':
      parts.push(`amount more than ${money(amount.amount)}`);
      break;
    case 'lessThan':
      parts.push(`amount less than ${money(amount.amount)}`);
      break;
  }
  if (c.fromDate !== null && c.toDate !== null) {
    parts.push(`${formatDate(c.fromDate)} to ${formatDate(c.toDate)}`);
  } else if (c.fromDate !== null) {
    parts.push(`from ${formatDate(c.fromDate)}`);
  } else if (c.toDate !== null) {
    parts.push(`until ${formatDate(c.toDate)}`);
  }
  return parts.join(', ');
}
