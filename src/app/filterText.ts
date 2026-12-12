import type { IsoDate } from '../domain/model';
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
