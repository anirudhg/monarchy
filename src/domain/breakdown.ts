import type { CategoryTree } from './categories';
import type { Id, IsoDate, Transaction } from './model';
import { minor, type Minor } from './money';

/** One row of a spending breakdown. id is a category or sub-category; null is uncategorized. */
export interface BreakdownRow {
  id: Id | null;
  name: string;
  /** Money spent. Negative when more came in than went out (uncategorized only). */
  amount: Minor;
  /** Share of everything spent, 0 to 1; null for a negative amount. */
  share: number | null;
  /** Something to look at: uncategorized money in, or transfers that don't net to zero. */
  check: boolean;
}

export interface Breakdown {
  /** Net: negative rows bring it down. */
  total: Minor;
  /** Largest first; negative rows last. */
  rows: BreakdownRow[];
}

type Spend = Pick<Transaction, 'amount' | 'subcategoryId'>;

/**
 * Spending by category. Expense categories, with refunds counted against them (a category
 * refunded in full drops out). Uncategorized counts in full, money in included, so an
 * uncategorized deposit shows up as negative spending to check. Transfers count too: when both
 * sides are imported they net to zero and drop out, so what's left is something to check.
 * Income and savings are left out.
 */
export function categoryBreakdown(
  transactions: readonly Spend[],
  tree: readonly CategoryTree[],
): Breakdown {
  const categoryOf = new Map<Id, Bucket>();
  for (const { category, subcategories } of tree) {
    if (category.kind !== 'expense' && category.kind !== 'transfer') continue;
    const bucket = { id: category.id, name: category.name, check: category.kind === 'transfer' };
    for (const sub of subcategories) categoryOf.set(sub.id, bucket);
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
  const group = tree.find(({ category }) => category.id === categoryId);
  const check = group?.category.kind === 'transfer';
  const subs = new Map<Id, Bucket>(
    group?.subcategories.map((s): [Id, Bucket] => [s.id, { id: s.id, name: s.name, check }]) ?? [],
  );
  return rank(transactions, (t) =>
    t.subcategoryId === null ? undefined : subs.get(t.subcategoryId),
  );
}

/** What a row adds up. `check` rows are kept at any amount but zero, and flagged. */
interface Bucket {
  id: Id | null;
  name: string;
  check: boolean;
}

const UNCATEGORIZED: Bucket = { id: null, name: 'Uncategorized', check: true };

function rank(transactions: readonly Spend[], rowOf: (t: Spend) => Bucket | undefined): Breakdown {
  const spent = new Map<Id | null, { bucket: Bucket; cents: number }>();
  for (const t of transactions) {
    const bucket = rowOf(t);
    if (bucket === undefined) continue;
    const entry = spent.get(bucket.id) ?? { bucket, cents: 0 };
    entry.cents -= t.amount;
    spent.set(bucket.id, entry);
  }
  const kept = [...spent.values()].filter(({ bucket, cents }) =>
    bucket.check ? cents !== 0 : cents > 0,
  );
  const positive = kept.reduce((sum, { cents }) => sum + Math.max(cents, 0), 0);
  const rows = kept
    .map(({ bucket, cents }) => ({
      id: bucket.id,
      name: bucket.name,
      amount: minor(cents),
      share: cents > 0 ? cents / positive : null,
      // Uncategorized spending is ordinary until it's filed; money in there isn't.
      check: bucket.id === null ? cents < 0 : bucket.check,
    }))
    .sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));
  return { total: minor(kept.reduce((sum, { cents }) => sum + cents, 0)), rows };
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
