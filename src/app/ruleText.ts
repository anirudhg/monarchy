import type { RuleCriteria } from '../domain/model';
import { formatMoney, type CurrencyCode } from '../domain/money';
import { formatDate } from './format';

export const FIELD_LABEL = { merchant: 'Merchant', description: 'Description' } as const;
export const MATCH_LABEL = {
  contains: 'contains',
  startsWith: 'starts with',
  endsWith: 'ends with',
} as const;

/** "Merchant contains “amazon”, up to $100.00, from Dec 1, 2026" */
export function describeCriteria(c: RuleCriteria, currency: CurrencyCode): string {
  const parts = [`${FIELD_LABEL[c.field]} ${MATCH_LABEL[c.match]} “${c.text}”`];
  const money = (m: NonNullable<RuleCriteria['minAmount']>) => formatMoney(m, currency);
  if (c.minAmount !== null && c.maxAmount !== null) {
    parts.push(`${money(c.minAmount)} to ${money(c.maxAmount)}`);
  } else if (c.minAmount !== null) {
    parts.push(`${money(c.minAmount)} or more`);
  } else if (c.maxAmount !== null) {
    parts.push(`up to ${money(c.maxAmount)}`);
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
