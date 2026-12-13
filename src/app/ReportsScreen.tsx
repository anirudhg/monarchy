import { useState } from 'react';
import {
  categoryBreakdown,
  periodRange,
  shiftPeriod,
  subcategoryBreakdown,
  type BreakdownRow,
  type Period,
} from '../domain/breakdown';
import { cashFlow } from '../domain/cashFlow';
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
import { CashFlowChart } from './CashFlowChart';
import { describeFilter } from './filterText';
import { FilterSheet } from './FilterSheet';
import { formatMonth, todayIso } from './format';
import { useAsync } from './useAsync';

/** What the report shows. Kept by the app while it's open. */
export interface ReportView {
  report: Report;
  period: Period;
  /** A day in the period shown; null for the current one. */
  anchor: IsoDate | null;
  /** Accounts and categories; the period sets the dates. */
  filter: TransactionFilter;
  /** Categories opened to show their sub-categories, in the spending report. */
  expanded: readonly Id[];
  /** Cash flow boxes split open, by their `opens` key. */
  flowExpanded: readonly string[];
}

export type Report = 'spending' | 'cashFlow';

export const DEFAULT_REPORT: ReportView = {
  report: 'spending',
  period: 'month',
  anchor: null,
  filter: NO_FILTER,
  expanded: [],
  flowExpanded: [],
};

const REPORTS: readonly (readonly [Report, string])[] = [
  ['spending', 'Spending'],
  ['cashFlow', 'Cash flow'],
];

const PERIODS: readonly (readonly [Period, string])[] = [
  ['month', 'Month'],
  ['year', 'Year'],
];

/**
 * Reports for a month or a year. Spending: a ranked list with a bar per category, since
 * spending is usually dominated by a few categories; tap a row for its transactions, and the
 * arrow on a category opens its sub-categories in place. Cash flow: where the money came from
 * and went, as a Sankey sized for a phone (decision 0017).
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
  const breakdown = categoryBreakdown(shown, tree);
  const flow = cashFlow(shown, tree, { open: view.flowExpanded });
  const filtered = isFiltered(view.filter);
  const change = (next: Partial<ReportView>) => {
    onViewChange({ ...view, ...next });
  };
  const step = (steps: number) => {
    change({ anchor: shiftPeriod(view.period, anchor, steps) });
  };
  const showTransactions = (subcategories: readonly (Id | null)[]) => {
    const picked = view.filter.subcategories;
    onShowTransactions({
      ...view.filter,
      subcategories:
        picked === null ? subcategories : subcategories.filter((id) => picked.includes(id)),
      from,
      to,
    });
  };
  const subcategoriesOf = (categoryId: Id) =>
    tree.find(({ category }) => category.id === categoryId)?.subcategories.map((s) => s.id) ?? [];
  const subcategoryName = new Map(
    tree.flatMap(({ subcategories }) => subcategories.map((s) => [s.id, s.name] as const)),
  );
  const accountName = new Map(accounts.map((a) => [a.id, a.name]));

  return (
    <section>
      <h1>Reports</h1>
      <div className="segmented" role="group" aria-label="Report">
        {REPORTS.map(([report, label]) => (
          <button
            key={report}
            type="button"
            aria-pressed={view.report === report}
            onClick={() => {
              change({ report });
            }}
          >
            {label}
          </button>
        ))}
      </div>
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
        {view.report === 'spending' ? (
          <p className="report-total">
            <span className="muted small">Spent</span>
            <strong>{formatMoney(breakdown.total, household.currency)}</strong>
          </p>
        ) : (
          <dl className="flow-stats">
            <div>
              <dt>In</dt>
              <dd>{formatMoney(flow.income, household.currency, { whole: true })}</dd>
            </div>
            {flow.taxes !== 0 && (
              <div>
                <dt>Taxes</dt>
                <dd>{formatMoney(flow.taxes, household.currency, { whole: true })}</dd>
              </div>
            )}
            <div>
              <dt>Spent</dt>
              <dd>{formatMoney(flow.spent, household.currency, { whole: true })}</dd>
            </div>
            <div>
              <dt>Kept</dt>
              <dd>
                {flow.savingRate === null ? '–' : `${String(Math.round(flow.savingRate * 100))}%`}
              </dd>
            </div>
          </dl>
        )}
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

      {view.report === 'cashFlow' ? (
        <>
          {flow.left.length === 0 && flow.right.length === 0 ? (
            <p className="muted">Nothing came in or went out in {periodName}.</p>
          ) : (
            <CashFlowChart
              flow={flow}
              currency={household.currency}
              onShowTransactions={showTransactions}
              onSplit={(key, open) => {
                change({
                  flowExpanded: open
                    ? [...view.flowExpanded, key]
                    : view.flowExpanded.filter((e) => e !== key),
                });
              }}
            />
          )}
          <p className="muted small">
            Money in is income; money out is taxes, savings and expenses. Kept is the share of
            income left after taxes and spending. Uncategorized money and transfers count in full,
            as their own boxes: ⚠ marks money that came in uncategorized, and transfers that don’t
            net to zero. Taxes withheld from paychecks will show once paycheck breakdown is set up.
          </p>
        </>
      ) : (
        <>
          {breakdown.rows.length === 0 ? (
            <p className="muted">Nothing spent in {periodName}.</p>
          ) : (
            <ul className="plain-list breakdown" aria-label="Categories">
              {breakdown.rows.map((row) => {
                const id = row.id;
                if (id === null) {
                  return (
                    <li key="uncategorized">
                      <div className="breakdown-item">
                        <BreakdownBar
                          row={row}
                          currency={household.currency}
                          onOpen={() => {
                            showTransactions([null]);
                          }}
                        />
                        <span className="breakdown-spacer" aria-hidden="true" />
                      </div>
                    </li>
                  );
                }
                const isOpen = view.expanded.includes(id);
                return (
                  <li key={id}>
                    <div className="breakdown-item">
                      <BreakdownBar
                        row={row}
                        currency={household.currency}
                        onOpen={() => {
                          showTransactions(subcategoriesOf(id));
                        }}
                      />
                      <button
                        type="button"
                        className="filter-expand"
                        aria-label={`Sub-categories of ${row.name}`}
                        aria-expanded={isOpen}
                        onClick={() => {
                          change({
                            expanded: isOpen
                              ? view.expanded.filter((e) => e !== id)
                              : [...view.expanded, id],
                          });
                        }}
                      />
                    </div>
                    {isOpen && (
                      <ul className="plain-list breakdown-subs" aria-label={row.name}>
                        {subcategoryBreakdown(shown, tree, id).rows.map((sub) => (
                          <li key={sub.id ?? 'none'}>
                            <div className="breakdown-item">
                              <BreakdownBar
                                row={sub}
                                currency={household.currency}
                                onOpen={() => {
                                  showTransactions([sub.id]);
                                }}
                              />
                              <span className="breakdown-spacer" aria-hidden="true" />
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <p className="muted small">
            Income and savings are left out. Refunds count against their category. Uncategorized
            money and transfers count in full: ⚠ marks money that came in uncategorized, and
            transfers that don’t net to zero.
          </p>
        </>
      )}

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

/**
 * A row: name and amount, and under them a bar as long as its share of what was spent.
 * A negative amount (more came in than went out) has no bar. Rows to check say so.
 */
function BreakdownBar({
  row,
  currency,
  onOpen,
}: {
  row: BreakdownRow;
  currency: string;
  onOpen: () => void;
}) {
  const share = row.share;
  const percent = share === null ? null : Math.round(share * 100);
  return (
    <button type="button" className="breakdown-row" onClick={onOpen}>
      <span className="breakdown-label">
        <span>{row.name}</span>
        <span>{formatMoney(row.amount, currency)}</span>
      </span>
      <span className="breakdown-bar-line">
        {share !== null && (
          <span
            className="breakdown-bar"
            style={{ width: `${String(Math.max(share * 100, 1))}%` }}
          />
        )}
        {percent !== null && (
          <span className="muted small">{percent < 1 ? '<1%' : `${String(percent)}%`}</span>
        )}
        {row.check && <span className="check-note small">⚠ Check this</span>}
      </span>
    </button>
  );
}
