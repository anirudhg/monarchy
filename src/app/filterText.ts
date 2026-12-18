import type { Id, IsoDate } from '../domain/model';
import type { TransactionFilter } from '../domain/transactionFilter';
import { formatDate } from './format';

/** What a section of the filter has ticked: "All", "None", the one name, or "2 of 5". */
export function summarizePicks(names: readonly string[], total: number): string {
  if (names.length === total) return 'All';
  const [only] = names;
  if (only === undefined) return 'None';
  if (names.length === 1) return only;
  return `${String(names.length)} of ${String(total)}`;
}

/** A date range in words, or null when there are no dates. */
export function describeDates(from: IsoDate | null, to: IsoDate | null): string | null {
  if (from !== null && to !== null) return `${formatDate(from)} – ${formatDate(to)}`;
  if (from !== null) return `From ${formatDate(from)}`;
  if (to !== null) return `Until ${formatDate(to)}`;
  return null;
}

/** "Groceries, Coffee Shops and 2 more · Nov 1, 2026 – Dec 31, 2026". */
export function describeFilter(
  filter: TransactionFilter,
  subcategoryName: ReadonlyMap<Id, string>,
  accountName: ReadonlyMap<Id, string>,
  tagName: ReadonlyMap<Id, string> = new Map(),
): string {
  const parts: string[] = [];
  const list = (names: readonly string[], none: string) => {
    const more = names.length - 2;
    if (names.length === 0) return none;
    return names.slice(0, 2).join(', ') + (more > 0 ? ` and ${String(more)} more` : '');
  };
  if (filter.subcategories !== null) {
    const names = filter.subcategories.map((id) =>
      id === null ? 'Uncategorized' : (subcategoryName.get(id) ?? 'Category'),
    );
    parts.push(list(names, 'No categories'));
  }
  if (filter.accounts !== null) {
    const names = filter.accounts.map((id) => accountName.get(id) ?? 'Account');
    parts.push(list(names, 'No accounts'));
  }
  const tagNames = (ids: readonly Id[]) =>
    list(
      ids.map((id) => tagName.get(id) ?? 'Tag'),
      '',
    );
  if (filter.onlyTags.length > 0) parts.push(`Only with ${tagNames(filter.onlyTags)}`);
  if (filter.leaveOutTags.length > 0) parts.push(`Leaving out ${tagNames(filter.leaveOutTags)}`);
  const dates = describeDates(filter.from, filter.to);
  if (dates !== null) parts.push(dates);
  return parts.join(' · ');
}
