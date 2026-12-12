import { useState } from 'react';
import {
  categoryBreakdown,
  periodRange,
  shiftPeriod,
  subcategoryBreakdown,
  type BreakdownRow,
  type Period,
} from '../domain/breakdown';
import type { Household, Id, IsoDate } from '../domain/model';
import { formatMoney } from '../domain/money';
import {
  applyFilter,
  isFiltered,
  NO_FILTER,
  type TransactionFilter,
} from '../domain/transactionFilter';
import { listAccounts } from '../storage/accounts';
import { listCategoryTree } from '../storage/households';
import type { MonarchyDb } from '../storage/schema';
import { listTransactions } from '../storage/transactions';
import { BackButton } from './BackButton';
import { describeFilter } from './filterText';
import { FilterSheet } from './FilterSheet';
import { formatMonth, todayIso } from './format';
import { useAsync } from './useAsync';

/** What the report shows. Kept by the app while it's open. */
export interface ReportView {
  period: Period;
  /** A day in the period shown; null for the current one. */
  anchor: IsoDate | null;
  /** Accounts and categories; the period sets the dates. */
  filter: TransactionFilter;
  /** The category opened to its sub-categories, if any. */
  categoryId: Id | null;
}

export const DEFAULT_REPORT: ReportView = {
  period: 'month',
  anchor: null,
  filter: NO_FILTER,
  categoryId: null,
};

const PERIODS: readonly (readonly [Period, string])[] = [
  ['month', 'Month'],
  ['year', 'Year'],
];

/**
 * Spending by category for a month or a year: a ranked list with a bar per row, since
 * spending is usually dominated by a few categories. Tap a category for its sub-categories,
 * and a sub-category for its transactions.
 */
export function ReportsScreen({
  db,
  household,
  dataVersion,
  view,
  onViewChange,
  onShowTransactions,
}: {
  db: MonarchyDb;
  household: Household;
  dataVersion: number;
  view: ReportView;
  onViewChange: (view: ReportView) => void;
  /** Opens Transactions with this filter. */
  onShowTransactions: (filter: TransactionFilter) => void;
}) {
  const [filtering, setFiltering] = useState(false);
  const data = useAsync(
    async () => {
      const [transactions, accounts, tree] = await Promise.all([
        listTransactions(db, household.id),
        listAccounts(db, household.id),
        listCategoryTree(db, household.id),
      ]);
      return { transactions, accounts, tree };
    },
    [db, household.id, dataVersion],
    { keepPrevious: true },
  );

  if (data.status !== 'ready') return null;
  const { transactions, accounts, tree } = data.value;
  if (transactions.length === 0) {
    return (
      <section>
        <h1>Reports</h1>
        <p className="muted">Nothing here yet. Import statements to see where your money goes.</p>
      </section>
    );
  }

  const today = todayIso();
  const anchor = view.anchor ?? today;
  const { from, to } = periodRange(view.period, anchor);
  const isCurrent = to >= today;
  const periodName = view.period === 'month' ? formatMonth(anchor.slice(0, 7)) : anchor.slice(0, 4);
  const inPeriod = applyFilter(transactions, { ...NO_FILTER, from, to });
  const shown = applyFilter(inPeriod, { ...view.filter, from: null, to: null });
  const open = tree.find(({ category }) => category.id === view.categoryId)?.category ?? null;
  const breakdown = open
    ? subcategoryBreakdown(shown, tree, open.id)
    : categoryBreakdown(shown, tree);
  const filtered = isFiltered(view.filter);
  const change = (next: Partial<ReportView>) => {
    onViewChange({ ...view, ...next });
  };
  const step = (steps: number) => {
    change({ anchor: shiftPeriod(view.period, anchor, steps) });
  };
  const showTransactions = (subcategoryId: Id | null) => {
    onShowTransactions({ ...view.filter, subcategories: [subcategoryId], from, to });
  };
  const subcategoryName = new Map(
    tree.flatMap(({ subcategories }) => subcategories.map((s) => [s.id, s.name] as const)),
  );
  const accountName = new Map(accounts.map((a) => [a.id, a.name]));

  return (
    <section>
      {open && (
        <BackButton
          label="All categories"
          onBack={() => {
            change({ categoryId: null });
          }}
        />
      )}
      <h1>{open ? open.name : 'Reports'}</h1>
      <div className="segmented" role="group" aria-label="Period">
        {PERIODS.map(([period, label]) => (
          <button
            key={period}
            type="button"
            aria-pressed={view.period === period}
            onClick={() => {
              change({ period });
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="period-stepper">
        <button
          type="button"
          className="secondary"
          aria-label={`Previous ${view.period}`}
          onClick={() => {
            step(-1);
          }}
        >
          ‹
        </button>
        <h2>{periodName}</h2>
        <button
          type="button"
          className="secondary"
          aria-label={`Next ${view.period}`}
          disabled={isCurrent}
          onClick={() => {
            step(1);
          }}
        >
          ›
        </button>
      </div>

      <div className="report-head">
        <p className="report-total">
          <span className="muted small">Spent</span>
          <strong>{formatMoney(breakdown.total, household.currency)}</strong>
        </p>
        <button
          type="button"
          className="secondary"
          onClick={() => {
            setFiltering(true);
          }}
        >
          {filtered ? 'Filter (on)' : 'Filter'}
        </button>
      </div>
      {filtered && (
        <div role="status" aria-label="Filter" className="filter-line">
          <p className="small">{describeFilter(view.filter, subcategoryName, accountName)}</p>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              change({ filter: NO_FILTER });
            }}
          >
            Clear
          </button>
        </div>
      )}

      {breakdown.rows.length === 0 ? (
        <p className="muted">Nothing spent in {periodName}.</p>
      ) : (
        <ul className="plain-list breakdown" aria-label={open ? open.name : 'Categories'}>
          {breakdown.rows.map((row) => (
            <li key={row.id ?? 'uncategorized'}>
              <BreakdownBar
                row={row}
                currency={household.currency}
                onOpen={() => {
                  if (open || row.id === null) showTransactions(row.id);
                  else change({ categoryId: row.id });
                }}
              />
            </li>
          ))}
        </ul>
      )}
      <p className="muted small">
        Spending only: income, transfers and savings are left out. Refunds count against their
        category.
      </p>

      {filtering && (
        <FilterSheet
          tree={tree}
          accounts={accounts.map((a) => ({ id: a.id, name: a.name }))}
          transactions={inPeriod}
          filter={view.filter}
          today={today}
          showDates={false}
          onApply={(filter) => {
            setFiltering(false);
            change({ filter: { ...filter, from: null, to: null } });
          }}
          onClose={() => {
            setFiltering(false);
          }}
        />
      )}
    </section>
  );
}

/** A row: name and amount, and under them a bar as long as its share of the total. */
function BreakdownBar({
  row,
  currency,
  onOpen,
}: {
  row: BreakdownRow;
  currency: string;
  onOpen: () => void;
}) {
  const percent = Math.round(row.share * 100);
  return (
    <button type="button" className="breakdown-row" onClick={onOpen}>
      <span className="breakdown-label">
        <span>{row.name}</span>
        <span>{formatMoney(row.amount, currency)}</span>
      </span>
      <span className="breakdown-bar-line">
        <span
          className="breakdown-bar"
          style={{ width: `${String(Math.max(row.share * 100, 1))}%` }}
        />
        <span className="muted small">{percent < 1 ? '<1%' : `${String(percent)}%`}</span>
      </span>
    </button>
  );
}
