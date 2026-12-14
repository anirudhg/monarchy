import type { Id, IsoDate, Transaction } from './model';
import { minor, type Minor } from './money';

/**
 * Filtering and sorting transactions: the Transactions list now, reports later.
 * Pure; the screen keeps the current filter while the app is open.
 */

export interface TransactionFilter {
  /** Sub-categories to keep, null meaning uncategorized. null: every category; []: none. */
  subcategories: readonly (Id | null)[] | null;
  /** Accounts to keep. null: every account; []: none. */
  accounts: readonly Id[] | null;
  /** Inclusive. null: open-ended. */
  from: IsoDate | null;
  to: IsoDate | null;
}

export const NO_FILTER: TransactionFilter = {
  subcategories: null,
  accounts: null,
  from: null,
  to: null,
};

export type TransactionSort = 'newest' | 'oldest' | 'largest' | 'smallest';

/** The parts of a transaction filtering and sorting look at. */
export type FilterTarget = Pick<
  Transaction,
  'id' | 'date' | 'amount' | 'subcategoryId' | 'accountId'
>;

export function isFiltered(filter: TransactionFilter): boolean {
  return (
    filter.subcategories !== null ||
    filter.accounts !== null ||
    filter.from !== null ||
    filter.to !== null
  );
}

export function applyFilter<T extends FilterTarget>(
  transactions: readonly T[],
  filter: TransactionFilter,
): T[] {
  const keep = filter.subcategories === null ? null : new Set(filter.subcategories);
  const accounts = filter.accounts === null ? null : new Set(filter.accounts);
  return transactions.filter(
    (t) =>
      (keep === null || keep.has(t.subcategoryId)) &&
      (accounts === null || accounts.has(t.accountId)) &&
      (filter.from === null || t.date >= filter.from) &&
      (filter.to === null || t.date <= filter.to),
  );
}

const newestFirst = (a: FilterTarget, b: FilterTarget) => b.date.localeCompare(a.date);

/** A sorted copy. Amounts sort by size: a large refund counts as large. Ties: newest first. */
export function sortTransactions<T extends FilterTarget>(
  transactions: readonly T[],
  sort: TransactionSort,
): T[] {
  const size = (t: FilterTarget) => Math.abs(t.amount);
  const compare: Record<TransactionSort, (a: T, b: T) => number> = {
    newest: newestFirst,
    oldest: (a, b) => a.date.localeCompare(b.date),
    largest: (a, b) => size(b) - size(a) || newestFirst(a, b),
    smallest: (a, b) => size(a) - size(b) || newestFirst(a, b),
  };
  return [...transactions].sort(compare[sort]);
}

/** Money in minus money out. */
export function totalOf(transactions: readonly Pick<Transaction, 'amount'>[]): Minor {
  return minor(transactions.reduce((sum, t) => sum + t.amount, 0));
}

export type DatePreset = 'thisMonth' | 'lastMonth' | 'thisYear';

const iso = (year: number, month: number, day: number): IsoDate =>
  new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);

/** The date range for a quick choice, given today's date. */
export function datePreset(preset: DatePreset, today: IsoDate): { from: IsoDate; to: IsoDate } {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7)) - 1;
  switch (preset) {
    case 'thisMonth':
      return { from: iso(year, month, 1), to: iso(year, month + 1, 0) };
    case 'lastMonth':
      return { from: iso(year, month - 1, 1), to: iso(year, month, 0) };
    case 'thisYear':
      return { from: iso(year, 0, 1), to: iso(year, 11, 31) };
  }
}

// Curly quotes (what the iPhone keyboard types) match straight ones.
const normalize = (text: string) =>
  text.trim().replace(/\s+/g, ' ').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').toLowerCase();

/**
 * Transactions whose cleaned merchant name or bank description contains `query`, ignoring
 * case, extra spaces and curly quotes. An empty search keeps everything.
 */
export function searchTransactions<T extends Pick<Transaction, 'merchant' | 'description'>>(
  transactions: readonly T[],
  query: string,
): T[] {
  const needle = normalize(query);
  if (needle === '') return [...transactions];
  return transactions.filter(
    (t) => normalize(t.merchant).includes(needle) || normalize(t.description).includes(needle),
  );
}
