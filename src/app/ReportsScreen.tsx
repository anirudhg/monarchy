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
import { formatMoney, minor } from '../domain/money';
import { spendingTrend, type TrendFocus } from '../domain/trend';
import { last12Months, yearSummary } from '../domain/yearSummary';
import {
  applyFilter,
  isFiltered,
  NO_FILTER,
  sortTransactions,
  type TransactionFilter,
} from '../domain/transactionFilter';
import { listAccounts } from '../storage/accounts';
import { listCategoryTree } from '../storage/households';
import { listRules } from '../storage/rules';
import type { MonarchyDb } from '../storage/schema';
import { listTransactions } from '../storage/transactions';
import { CashFlowChart } from './CashFlowChart';
import { describeFilter } from './filterText';
import { FilterSheet } from './FilterSheet';
import { formatMonth, formatMonthName, formatShortMonth, todayIso } from './format';
import { TransactionList } from './TransactionList';
import { TrendChart } from './TrendChart';
import { useAsync } from './useAsync';

/** What the report shows. Kept by the app while it's open. */
export interface ReportView {
  report: Report;
  /** Month or year, for each report that has the choice. */
  periods: Readonly<Record<'spending' | 'cashFlow', Period> & { year: YearPeriod }>;
  /** A day in the period shown; null for the current one. */
  anchor: IsoDate | null;
  /** Accounts and categories; the period sets the dates. */
  filter: TransactionFilter;
  /** Categories opened to show their sub-categories, in the spending report. */
  expanded: readonly Id[];
  /** Cash flow boxes split open, by their `opens` key. */
  flowExpanded: readonly string[];
  /** What the Trends bars follow. */
  trendFocus: TrendFocus;
  /** Categories opened to show their sub-categories, in Trends. */
  trendExpanded: readonly Id[];
}

export type Report = 'year' | 'spending' | 'cashFlow' | 'trends';

/** Your year: a calendar year, or the 12 months up to this one. */
export type YearPeriod = 'year' | 'last12';

export const DEFAULT_REPORT: ReportView = {
  // Your year first (decision 0020). A month's spending is what's usually checked when
  // spending; cash flow evens out over a year.
  report: 'year',
  periods: { year: 'year', spending: 'month', cashFlow: 'year' },
  anchor: null,
  filter: NO_FILTER,
  expanded: [],
  flowExpanded: [],
  trendFocus: null,
  trendExpanded: [],
};

const REPORTS: readonly (readonly [Report, string])[] = [
  ['year', 'Your year'],
  ['spending', 'Spending'],
  ['cashFlow', 'Cash flow'],
  ['trends', 'Trends'],
];

const PERIODS: readonly (readonly [Period, string])[] = [
  ['month', 'Month'],
  ['year', 'Year'],
];

const YEAR_PERIODS: readonly (readonly [YearPeriod, string])[] = [
  ['year', 'Year'],
  ['last12', 'Last 12 months'],
];

/** "Jan–Mar", or with the year when the period can span two: "Jan–Mar 2026", "Dec 2025–Feb 2026". */
function monthRun([first, last]: readonly [string, string], withYear: boolean): string {
  const end = withYear ? formatShortMonth(last) : formatMonthName(last);
  if (first === last) return end;
  const sameYear = first.slice(0, 4) === last.slice(0, 4);
  const start = withYear && !sameYear ? formatShortMonth(first) : formatMonthName(first);
  return `${start}–${end}`;
}

/**
 * Reports for a month or a year. Your year: what came in, went out and was kept, at a glance
 * (decision 0020). Spending: a ranked list with a bar per category, since
 * spending is usually dominated by a few categories; tap a row for its transactions, and the
 * arrow on a category opens its sub-categories in place. Cash flow: where the money came from
 * and went, as a Sankey sized for a phone (decision 0017). Trends: a year's spending month by
 * month, for everything or one category, with a month opening its report (decision 0018).
 */
export function ReportsScreen({
  db,
  household,
  dataVersion,
  view,
  onViewChange,
  onEdited,
}: {
  db: MonarchyDb;
  household: Household;
  dataVersion: number;
  view: ReportView;
  onViewChange: (view: ReportView) => void;
  /** After a transaction is changed from a list in a report. */
  onEdited: () => void;
}) {
  const [filtering, setFiltering] = useState(false);
  // The Trends month tapped, "YYYY-MM".
  const [month, setMonth] = useState<string | null>(null);
  // The Spending row whose transactions are listed under it: a category's id, a
  // sub-category's as "sub:<id>", or "uncategorized".
  const [listed, setListed] = useState<string | null>(null);
  const data = useAsync(
    async () => {
      const [transactions, accounts, tree, rules] = await Promise.all([
        listTransactions(db, household.id),
        listAccounts(db, household.id),
        listCategoryTree(db, household.id),
        listRules(db, household.id),
      ]);
      return { transactions, accounts, tree, rules };
    },
    [db, household.id, dataVersion],
    { keepPrevious: true },
  );

  if (data.status !== 'ready') return null;
  const { transactions, accounts, tree, rules } = data.value;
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
  // Trends always shows a year; Your year shows one or the last 12 months.
  const last12 = view.report === 'year' && view.periods.year === 'last12';
  const period =
    view.report === 'trends' || view.report === 'year' ? 'year' : view.periods[view.report];
  const { from, to } = last12 ? last12Months(today) : periodRange(period, anchor);
  const isCurrent = to >= today;
  const periodName = last12
    ? 'the last 12 months'
    : period === 'month'
      ? formatMonth(anchor.slice(0, 7))
      : anchor.slice(0, 4);
  const inPeriod = applyFilter(transactions, { ...NO_FILTER, from, to });
  const shown = applyFilter(inPeriod, { ...view.filter, from: null, to: null });
  const breakdown = categoryBreakdown(shown, tree);
  const flow = cashFlow(shown, tree, { open: view.flowExpanded });
  // A category or sub-category with nothing spent this year isn't in the list to pick, so
  // follow everything.
  const subRows = (categoryId: Id, from = shown) =>
    subcategoryBreakdown(from, tree, categoryId).rows;
  const wanted = view.trendFocus;
  const wantedCategory = wanted && breakdown.rows.find((row) => row.id === wanted.category);
  const wantedSub =
    wanted?.subcategory !== undefined && wanted.category !== null
      ? subRows(wanted.category).find((row) => row.id === wanted.subcategory)
      : undefined;
  const focus = wantedCategory && (wanted.subcategory === undefined || wantedSub) ? wanted : null;
  const trend = spendingTrend(shown, tree, { year: Number(anchor.slice(0, 4)), today, focus });
  // A Trends month tapped: the totals and the list show it.
  const picked = trend.months.find((m) => m.month === month) ?? null;
  const pickedShown = picked ? shown.filter((t) => t.date.startsWith(picked.month)) : shown;
  const pickedBreakdown = picked ? categoryBreakdown(pickedShown, tree) : breakdown;
  const followedCategory = focus ? wantedCategory : undefined;
  const followed = focus ? (wantedSub ?? wantedCategory) : undefined;
  /** The month's rows, with what's followed kept at $0 for a month it had nothing in. */
  const keepFollowed = (rows: BreakdownRow[], kept: BreakdownRow | undefined) =>
    kept && !rows.some((row) => row.id === kept.id)
      ? [...rows, { ...kept, amount: minor(0), share: null }]
      : rows;
  const trendRows = keepFollowed(pickedBreakdown.rows, followedCategory ?? undefined);
  const summary = yearSummary(
    applyFilter(transactions, { ...view.filter, from: null, to: null }),
    tree,
    { from, to, today },
  );
  const filtered = isFiltered(view.filter);
  const change = (next: Partial<ReportView>) => {
    onViewChange({ ...view, ...next });
  };
  const step = (steps: number) => {
    setMonth(null);
    change({ anchor: shiftPeriod(period, anchor, steps) });
  };
  const subcategoriesOf = (categoryId: Id) =>
    tree.find(({ category }) => category.id === categoryId)?.subcategories.map((s) => s.id) ?? [];
  const subcategoryName = new Map(
    tree.flatMap(({ subcategories }) => subcategories.map((s) => [s.id, s.name] as const)),
  );
  const accountName = new Map(accounts.map((a) => [a.id, a.name]));
  /** These sub-categories' transactions (null: uncategorized), newest first, opening in place. */
  const transactionsOf = (ids: readonly (Id | null)[], from = shown) => (
    <TransactionList
      db={db}
      household={household}
      tree={tree}
      rules={rules}
      transactions={sortTransactions(
        from.filter((t) => ids.includes(t.subcategoryId)),
        'newest',
      )}
      accountName={accountName}
      subcategoryName={subcategoryName}
      onEdited={onEdited}
    />
  );
  /** A row's transactions, listed right under it. */
  const listUnder = (name: string, ids: readonly (Id | null)[], from = shown) => (
    <div role="region" aria-label={`${name} transactions`}>
      {transactionsOf(ids, from)}
    </div>
  );
  const toggleList = (key: string) => {
    setListed(listed === key ? null : key);
  };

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
      {view.report === 'year' && (
        <div className="segmented" role="group" aria-label="Period">
          {YEAR_PERIODS.map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={view.periods.year === value}
              onClick={() => {
                change({ periods: { ...view.periods, year: value } });
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {(view.report === 'spending' || view.report === 'cashFlow') && (
        <div className="segmented" role="group" aria-label="Period">
          {PERIODS.map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={period === value}
              onClick={() => {
                if (view.report === 'spending' || view.report === 'cashFlow')
                  change({ periods: { ...view.periods, [view.report]: value } });
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {!last12 && (
        <div className="period-stepper">
          <button
            type="button"
            className="secondary"
            aria-label={`Previous ${period}`}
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
            aria-label={`Next ${period}`}
            disabled={isCurrent}
            onClick={() => {
              step(1);
            }}
          >
            ›
          </button>
        </div>
      )}

      <div className="report-head">
        {view.report === 'spending' ? (
          <p className="report-total">
            <span className="muted small">Spent</span>
            <strong>{formatMoney(breakdown.total, household.currency)}</strong>
          </p>
        ) : view.report === 'trends' ? (
          <dl className="flow-stats">
            <div>
              <dt>
                {followed?.name ?? 'Spent'}
                {picked && ` · ${formatShortMonth(picked.month)}`}
              </dt>
              <dd>
                {formatMoney(picked ? picked.amount : trend.total, household.currency, {
                  whole: true,
                })}
              </dd>
            </div>
            <div>
              <dt>Per month</dt>
              <dd>
                {trend.average === null
                  ? '–'
                  : formatMoney(trend.average, household.currency, { whole: true })}
              </dd>
            </div>
          </dl>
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

      {view.report === 'year' ? (
        shown.length === 0 ? (
          <p className="muted">Nothing came in or went out in {periodName}.</p>
        ) : (
          <dl className="group" aria-label="At a glance">
            <div className="value-row">
              <dt>Spent per month</dt>
              <dd>
                {summary.perMonth === null
                  ? '–'
                  : formatMoney(summary.perMonth, household.currency, { whole: true })}
              </dd>
            </div>
            {summary.change && (
              <div className="value-row">
                <dt>
                  {last12
                    ? 'Compared with a year ago'
                    : `Compared with ${String(Number(anchor.slice(0, 4)) - 1)}`}
                </dt>
                <dd>
                  {summary.change.direction === 'same'
                    ? 'About the same'
                    : `${String(summary.change.percent)}% ${summary.change.direction}`}
                </dd>
              </div>
            )}
            {summary.missing.length > 0 && (
              <div className="value-row">
                <dt>Not imported yet</dt>
                <dd>{summary.missing.map((run) => monthRun(run, last12)).join(', ')}</dd>
              </div>
            )}
          </dl>
        )
      ) : view.report === 'trends' ? (
        breakdown.rows.length === 0 ? (
          <p className="muted">Nothing spent in {periodName}.</p>
        ) : (
          <>
            <TrendChart
              trend={trend}
              currency={household.currency}
              today={today}
              selected={month}
              onSelect={setMonth}
            />
            <ul className="plain-list breakdown" aria-label="Follow">
              <li>
                <div className="breakdown-item">
                  <button
                    type="button"
                    className="breakdown-row"
                    aria-pressed={focus === null}
                    onClick={() => {
                      change({ trendFocus: null });
                    }}
                  >
                    <span className="breakdown-label">
                      <span>All spending</span>
                      <span>{formatMoney(pickedBreakdown.total, household.currency)}</span>
                    </span>
                  </button>
                  <span className="breakdown-spacer" aria-hidden="true" />
                </div>
              </li>
              {trendRows.map((row) => {
                const id = row.id;
                const isFollowed =
                  focus !== null && focus.category === id && focus.subcategory === undefined;
                const follow = () => {
                  change({ trendFocus: isFollowed ? null : { category: id } });
                };
                if (id === null) {
                  return (
                    <li key="uncategorized">
                      <div className="breakdown-item">
                        <BreakdownBar
                          row={row}
                          currency={household.currency}
                          pressed={isFollowed}
                          onOpen={follow}
                        />
                        <span className="breakdown-spacer" aria-hidden="true" />
                      </div>
                      {isFollowed && listUnder(row.name, [null], pickedShown)}
                    </li>
                  );
                }
                const isOpen = view.trendExpanded.includes(id);
                const subs = keepFollowed(
                  subRows(id, pickedShown),
                  focus?.category === id ? (wantedSub ?? undefined) : undefined,
                );
                return (
                  <li key={id}>
                    <div className="breakdown-item">
                      <BreakdownBar
                        row={row}
                        currency={household.currency}
                        pressed={isFollowed}
                        onOpen={follow}
                      />
                      <button
                        type="button"
                        className="filter-expand"
                        aria-label={`Sub-categories of ${row.name}`}
                        aria-expanded={isOpen}
                        onClick={() => {
                          change({
                            trendExpanded: isOpen
                              ? view.trendExpanded.filter((e) => e !== id)
                              : [...view.trendExpanded, id],
                          });
                        }}
                      />
                    </div>
                    {isFollowed && listUnder(row.name, subcategoriesOf(id), pickedShown)}
                    {isOpen && (
                      <ul className="plain-list breakdown-subs" aria-label={row.name}>
                        {subs.map((sub) => {
                          const subId = sub.id;
                          const subFollowed =
                            subId !== null && focus !== null && focus.subcategory === subId;
                          return (
                            <li key={subId ?? 'none'}>
                              <div className="breakdown-item">
                                <BreakdownBar
                                  row={sub}
                                  currency={household.currency}
                                  pressed={subFollowed}
                                  onOpen={() => {
                                    if (subId === null) return;
                                    change({
                                      trendFocus: subFollowed
                                        ? null
                                        : { category: id, subcategory: subId },
                                    });
                                  }}
                                />
                                <span className="breakdown-spacer" aria-hidden="true" />
                              </div>
                              {subFollowed && listUnder(sub.name, [subId], pickedShown)}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          </>
        )
      ) : view.report === 'cashFlow' ? (
        <>
          {flow.left.length === 0 && flow.right.length === 0 ? (
            <p className="muted">Nothing came in or went out in {periodName}.</p>
          ) : (
            <CashFlowChart
              flow={flow}
              currency={household.currency}
              transactions={(ids) => transactionsOf(ids)}
              onSplit={(key, open) => {
                change({
                  flowExpanded: open
                    ? [...view.flowExpanded, key]
                    : view.flowExpanded.filter((e) => e !== key),
                });
              }}
            />
          )}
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
                          pressed={listed === 'uncategorized'}
                          onOpen={() => {
                            toggleList('uncategorized');
                          }}
                        />
                        <span className="breakdown-spacer" aria-hidden="true" />
                      </div>
                      {listed === 'uncategorized' && listUnder(row.name, [null])}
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
                        pressed={listed === id}
                        onOpen={() => {
                          toggleList(id);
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
                    {listed === id && listUnder(row.name, subcategoriesOf(id))}
                    {isOpen && (
                      <ul className="plain-list breakdown-subs" aria-label={row.name}>
                        {subcategoryBreakdown(shown, tree, id).rows.map((sub) => (
                          <li key={sub.id ?? 'none'}>
                            <div className="breakdown-item">
                              <BreakdownBar
                                row={sub}
                                currency={household.currency}
                                pressed={listed === `sub:${String(sub.id)}`}
                                onOpen={() => {
                                  toggleList(`sub:${String(sub.id)}`);
                                }}
                              />
                              <span className="breakdown-spacer" aria-hidden="true" />
                            </div>
                            {listed === `sub:${String(sub.id)}` && listUnder(sub.name, [sub.id])}
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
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
 * A negative amount (more came in than went out) has no bar. `pressed` makes it a toggle.
 */
function BreakdownBar({
  row,
  currency,
  onOpen,
  pressed,
}: {
  row: BreakdownRow;
  currency: string;
  onOpen: () => void;
  pressed?: boolean;
}) {
  const share = row.share;
  const percent = share === null ? null : Math.round(share * 100);
  return (
    <button type="button" className="breakdown-row" aria-pressed={pressed} onClick={onOpen}>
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
      </span>
    </button>
  );
}
