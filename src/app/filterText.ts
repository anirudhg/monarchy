import type { CategoryTree } from '../domain/categories';
import type { IsoDate } from '../domain/model';
import { filterCount, type TransactionFilter } from '../domain/transactionFilter';
import { formatDate } from './format';

/** The Filter button, with how many things it picks: "Filter · 2". */
export function filterButtonText(
  filter: TransactionFilter,
  tree: readonly CategoryTree[],
  accounts: number,
): string {
  const n = filterCount(filter, {
    categories: tree.map((g) => g.subcategories.filter((s) => !s.archived).map((s) => s.id)),
    accounts,
  });
  return n === 0 ? 'Filter' : `Filter · ${String(n)}`;
}

/** What a section of the filter has ticked: "All", "None", the one name, "All but 1" or "2 of 5". */
export function summarizePicks(names: readonly string[], total: number): string {
  if (names.length === total) return 'All';
  const [only] = names;
  if (only === undefined) return 'None';
  if (names.length === 1) return only;
  if (names.length === total - 1) return 'All but 1';
  return `${String(names.length)} of ${String(total)}`;
}

/** A date range in words, or null when there are no dates. */
export function describeDates(from: IsoDate | null, to: IsoDate | null): string | null {
  if (from !== null && to !== null) return `${formatDate(from)} – ${formatDate(to)}`;
  if (from !== null) return `From ${formatDate(from)}`;
  if (to !== null) return `Until ${formatDate(to)}`;
  return null;
}
