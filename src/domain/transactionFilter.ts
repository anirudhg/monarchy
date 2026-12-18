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
  /** Keep only transactions with any of these tags. []: no limit. */
  onlyTags: readonly Id[];
  /** Leave out transactions with any of these tags. */
  leaveOutTags: readonly Id[];
}

export const NO_FILTER: TransactionFilter = {
  subcategories: null,
  accounts: null,
  from: null,
  to: null,
  onlyTags: [],
  leaveOutTags: [],
};

export type TransactionSort = 'newest' | 'oldest' | 'largest' | 'smallest';

/** The parts of a transaction filtering and sorting look at. */
export type FilterTarget = Pick<
  Transaction,
  'id' | 'date' | 'amount' | 'subcategoryId' | 'accountId' | 'tagIds'
>;

export function isFiltered(filter: TransactionFilter): boolean {
  return (
    filter.subcategories !== null ||
    filter.accounts !== null ||
    filter.from !== null ||
    filter.to !== null ||
    filter.onlyTags.length > 0 ||
    filter.leaveOutTags.length > 0
  );
}

/**
 * How many things the filter picks, for its button: each tag, and the dates once. Accounts and
 * categories count what's ticked, or what's left out where that's fewer, so leaving one out
 * counts one. A whole category counts once; one ticked in part, each of its sub-categories.
 * Uncategorized is one more. `categories` holds each category's sub-category ids. A section with
 * nothing ticked still filters, so it counts once.
 */
export function filterCount(
  filter: TransactionFilter,
  options: { categories: readonly (readonly Id[])[]; accounts: number },
): number {
  const atLeastOne = (n: number) => Math.max(n, 1);
  let count = filter.onlyTags.length + filter.leaveOutTags.length;
  if (filter.from !== null || filter.to !== null) count += 1;
  if (filter.accounts !== null) {
    const ticked = new Set(filter.accounts).size;
    count += atLeastOne(Math.min(ticked, Math.max(0, options.accounts - ticked)));
  }
  if (filter.subcategories !== null) {
    const picked = new Set(filter.subcategories);
    let ticked = picked.has(null) ? 1 : 0;
    let leftOut = picked.has(null) ? 0 : 1;
    const counted = new Set<Id | null>([null]);
    for (const ids of options.categories) {
      const on = ids.filter((id) => picked.has(id));
      for (const id of on) counted.add(id);
      const off = ids.length - on.length;
      ticked += on.length === 0 ? 0 : off === 0 ? 1 : on.length;
      leftOut += off === 0 ? 0 : on.length === 0 ? 1 : off;
    }
    // Any not in a category given (archived, say) count as ticked on their own.
    ticked += filter.subcategories.filter((id) => !counted.has(id)).length;
    count += atLeastOne(Math.min(ticked, leftOut));
  }
  return count;
}

/** The filter without these tags (ones deleted, say), wherever they're ticked. */
export function withoutTags(
  filter: TransactionFilter,
  drop: (id: Id) => boolean,
): TransactionFilter {
  return {
    ...filter,
    onlyTags: filter.onlyTags.filter((id) => !drop(id)),
    leaveOutTags: filter.leaveOutTags.filter((id) => !drop(id)),
  };
}

function sameSet<T>(a: readonly T[] | null, b: readonly T[] | null): boolean {
  if (a === null || b === null) return a === b;
  const set = new Set(a);
  return set.size === new Set(b).size && b.every((x) => set.has(x));
}

/** Whether two filters keep the same transactions, whatever order things were ticked in. */
export function sameFilter(a: TransactionFilter, b: TransactionFilter): boolean {
  return (
    sameSet(a.subcategories, b.subcategories) &&
    sameSet(a.accounts, b.accounts) &&
    a.from === b.from &&
    a.to === b.to &&
    sameSet(a.onlyTags, b.onlyTags) &&
    sameSet(a.leaveOutTags, b.leaveOutTags)
  );
}

export function applyFilter<T extends FilterTarget>(
  transactions: readonly T[],
  filter: TransactionFilter,
): T[] {
  const keep = filter.subcategories === null ? null : new Set(filter.subcategories);
  const accounts = filter.accounts === null ? null : new Set(filter.accounts);
  const only = new Set(filter.onlyTags);
  const leaveOut = new Set(filter.leaveOutTags);
  return transactions.filter(
    (t) =>
      (keep === null || keep.has(t.subcategoryId)) &&
      (accounts === null || accounts.has(t.accountId)) &&
      (filter.from === null || t.date >= filter.from) &&
      (filter.to === null || t.date <= filter.to) &&
      (only.size === 0 || t.tagIds.some((id) => only.has(id))) &&
      !t.tagIds.some((id) => leaveOut.has(id)),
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
