import type { Period } from './breakdown';
import { NO_FILTER, type TransactionFilter } from './transactionFilter';

/** The reports, each with its own filter (decision 0031). */
export type Report = 'spending' | 'cashFlow' | 'trends' | 'recurring';

export const REPORTS: readonly Report[] = ['spending', 'cashFlow', 'trends', 'recurring'];

/** Recurring: how often, for the groups under Next 30 days. */
export type RecurringEvery = 'all' | 'month' | 'year' | 'other';

/** What a report opens with: its filter, and its period or how often where it has one. */
export interface SavedReport {
  /** Never with dates: the report's period sets them. */
  filter: TransactionFilter;
  period?: Period;
  every?: RecurringEvery;
}

export type SavedReports = Partial<Record<Report, SavedReport>>;

/** A stored filter with today's parts: dates dropped, and any part it predates empty. */
export function reportFilter(stored: Partial<TransactionFilter>): TransactionFilter {
  return { ...NO_FILTER, ...stored, from: null, to: null };
}
