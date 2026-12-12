import type { CategoryTree } from './categories';
import type { Id, IsoDate, Transaction } from './model';
import { minor, type Minor } from './money';

/** One row of a spending breakdown. id is a category or sub-category; null is uncategorized. */
export interface BreakdownRow {
  id: Id | null;
  name: string;
  /** Money spent, as a positive amount. */
  amount: Minor;
  /** Share of the total, 0 to 1. */
  share: number;
}

export interface Breakdown {
  total: Minor;
  /** Largest first. */
  rows: BreakdownRow[];
}

type Spend = Pick<Transaction, 'amount' | 'subcategoryId'>;

/**
 * Spending by category: expense categories only (income, transfers and savings are left out).
 * Refunds count against their category, and a category refunded in full drops out.
 * Uncategorized counts only money going out, since it mixes in income and payments.
 */
export function categoryBreakdown(
  transactions: readonly Spend[],
  tree: readonly CategoryTree[],
): Breakdown {
  const categoryOf = new Map<Id, { id: Id; name: string }>();
  for (const { category, subcategories } of tree) {
    if (category.kind !== 'expense') continue;
    for (const sub of subcategories) categoryOf.set(sub.id, category);
  }
  return rank(transactions, (t) =>
    t.subcategoryId === null ? UNCATEGORIZED : categoryOf.get(t.subcategoryId),
  );
}

/** Spending in one category, by sub-category. */
export function subcategoryBreakdown(
  transactions: readonly Spend[],
  tree: readonly CategoryTree[],
  categoryId: Id,
): Breakdown {
  const subs = new Map<Id, { id: Id; name: string }>(
    tree
      .find(({ category }) => category.id === categoryId)
      ?.subcategories.map((s): [Id, { id: Id; name: string }] => [s.id, s]) ?? [],
  );
  return rank(transactions, (t) =>
    t.subcategoryId === null ? undefined : subs.get(t.subcategoryId),
  );
}

const UNCATEGORIZED = { id: null, name: 'Uncategorized' };

function rank(
  transactions: readonly Spend[],
  rowOf: (t: Spend) => { id: Id | null; name: string } | undefined,
): Breakdown {
  const spent = new Map<Id | null, { name: string; cents: number }>();
  for (const t of transactions) {
    const row = rowOf(t);
    if (row === undefined) continue;
    if (row.id === null && t.amount > 0) continue;
    const entry = spent.get(row.id) ?? { name: row.name, cents: 0 };
    entry.cents -= t.amount;
    spent.set(row.id, entry);
  }
  const kept = [...spent].filter(([, { cents }]) => cents > 0);
  const total = kept.reduce((sum, [, { cents }]) => sum + cents, 0);
  const rows = kept
    .map(([id, { name, cents }]) => ({ id, name, amount: minor(cents), share: cents / total }))
    .sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));
  return { total: minor(total), rows };
}

export type Period = 'month' | 'year';

const iso = (year: number, month: number, day: number): IsoDate =>
  new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);

/** The first and last day of the month or year that `date` falls in. */
export function periodRange(period: Period, date: IsoDate): { from: IsoDate; to: IsoDate } {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7)) - 1;
  return period === 'month'
    ? { from: iso(year, month, 1), to: iso(year, month + 1, 0) }
    : { from: iso(year, 0, 1), to: iso(year, 11, 31) };
}

/** The first day of the month or year `steps` away from the one `date` falls in. */
export function shiftPeriod(period: Period, date: IsoDate, steps: number): IsoDate {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7)) - 1;
  return period === 'month' ? iso(year, month + steps, 1) : iso(year + steps, 0, 1);
}
