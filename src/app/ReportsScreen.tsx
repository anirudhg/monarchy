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
import type { Household, Id, IsoDate, Transaction } from '../domain/model';
import { formatMoney, minor } from '../domain/money';
import {
  deductionSubcategories,
  paycheckOffers,
  vestAccountId,
  withPaychecks,
} from '../domain/paychecks';
import { findRecurring } from '../domain/recurring';
import {
  REPORTS as ALL_REPORTS,
  type RecurringEvery,
  type Report,
  type SavedReport,
  type SavedReports,
} from '../domain/savedReports';
import { spendingTrend, type TrendFocus } from '../domain/trend';
import {
  applyFilter,
  isFiltered,
  NO_FILTER,
  sameFilter,
  sortTransactions,
  withoutTags,
  type TransactionFilter,
} from '../domain/transactionFilter';
import { listAccounts } from '../storage/accounts';
import { listCategoryTree } from '../storage/households';
import { listRecurringAnswers, listRecurringNames } from '../storage/recurring';
import { listRules } from '../storage/rules';
import { listTags } from '../storage/tags';
import type { MonarchyDb } from '../storage/schema';
import { listPaychecks } from '../storage/paychecks';
import { listTransactions } from '../storage/transactions';
import { CashFlowChart } from './CashFlowChart';
import { PaycheckOfferCard } from './Paychecks';
import { describeFilter } from './filterText';
import { FilterSheet } from './FilterSheet';
import { RecurringReport } from './RecurringReport';
import { formatMonth, formatShortMonth, todayIso } from './format';
import { TransactionList } from './TransactionList';
import { TrendChart } from './TrendChart';
import { toError, useAsync } from './useAsync';
import { Loading } from './Loading';

/** What the report shows. Kept by the app while it's open. */
export interface ReportView {
  report: Report;
  /** Month or year, for each report that has the choice. */
  periods: Readonly<Record<'spending' | 'cashFlow', Period>>;
  /** A day in the period shown; null for the current one. */
  anchor: IsoDate | null;
  /** Each report's own filter (decision 0031); the period sets the dates. */
  filters: Readonly<Record<Report, TransactionFilter>>;
  /** Categories opened to show their sub-categories, in the spending report. */
  expanded: readonly Id[];
  /** Cash flow boxes split open, by their `opens` key. */
  flowExpanded: readonly string[];
  /** What the Trends bars follow. */
  trendFocus: TrendFocus;
  /** Categories opened to show their sub-categories, in Trends. */
  trendExpanded: readonly Id[];
  /** Recurring: how often, for the groups under Next 30 days. */
  recurringEvery: RecurringEvery;
  /** Recurring sections open: "next", "stopped", a category's id or "uncategorized". */
  recurringOpen: readonly string[];
}

export const DEFAULT_REPORT: ReportView = {
  report: 'spending',
  // A month's spending is what's usually checked; cash flow evens out over a year.
  periods: { spending: 'month', cashFlow: 'year' },
  anchor: null,
  filters: { spending: NO_FILTER, cashFlow: NO_FILTER, trends: NO_FILTER, recurring: NO_FILTER },
  expanded: [],
  flowExpanded: [],
  trendFocus: null,
  trendExpanded: [],
  recurringEvery: 'all',
  recurringOpen: ['next'],
};

/** What a report would save now: its filter, and its period or how often where it has one. */
function savedFrom(view: ReportView, report: Report): SavedReport {
  const filter = view.filters[report];
  if (report === 'spending' || report === 'cashFlow') {
    return { filter, period: view.periods[report] };
  }
  return report === 'recurring' ? { filter, every: view.recurringEvery } : { filter };
}

const sameSaved = (a: SavedReport, b: SavedReport) =>
  sameFilter(a.filter, b.filter) && a.period === b.period && a.every === b.every;

/** The view the app opens with: each report as you saved it, the rest as they start. */
export function openReports(saved: SavedReports): ReportView {
  const view: ReportView & { filters: Record<Report, TransactionFilter> } = {
    ...DEFAULT_REPORT,
    filters: { ...DEFAULT_REPORT.filters },
  };
  let periods = { ...view.periods };
  for (const report of ALL_REPORTS) {
    const one = saved[report];
    if (!one) continue;
    view.filters[report] = one.filter;
    if ((report === 'spending' || report === 'cashFlow') && one.period) {
      periods = { ...periods, [report]: one.period };
    }
    if (report === 'recurring' && one.every) view.recurringEvery = one.every;
  }
  return { ...view, periods };
}

const REPORTS: readonly (readonly [Report, string])[] = [
  ['spending', 'Spending'],
  ['cashFlow', 'Cash flow'],
  ['trends', 'Trends'],
  ['recurring', 'Recurring'],
];

const PERIODS: readonly (readonly [Period, string])[] = [
  ['month', 'Month'],
  ['year', 'Year'],
];

/**
 * Reports for a month or a year. Spending: a ranked list with a bar per category, since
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
  saved,
  onSave,
  onEdited,
  onSetUpPaycheck,
  onPaycheckNotNow,
}: {
  db: MonarchyDb;
  household: Household;
  dataVersion: number;
  view: ReportView;
  onViewChange: (view: ReportView) => void;
  /** What each report opens with. */
  saved: SavedReports;
  /** Keeps what this report shows now as what it opens with. */
  onSave: (report: Report, saved: SavedReport) => Promise<void>;
  /** After a transaction is changed from a list in a report. */
  onEdited: () => void;
  /** Sets up a paycheck from a deposit, or updates one (templateId). */
  onSetUpPaycheck?: (templateId: Id | null, depositId: Id) => void;
  /** "Not now" on Cash flow's paycheck offer; null once answered, until the app is reopened. */
  onPaycheckNotNow?: (() => void) | null;
}) {
  const [filtering, setFiltering] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  // The Trends month tapped, "YYYY-MM".
  const [month, setMonth] = useState<string | null>(null);
  // The Spending row whose transactions are listed under it: a category's id, a
  // sub-category's as "sub:<id>", or "uncategorized".
  const [listed, setListed] = useState<string | null>(null);
  const data = useAsync(
    async () => {
      const [transactions, accounts, tree, rules, answers, names, paychecks, tags] =
        await Promise.all([
          listTransactions(db, household.id),
          listAccounts(db, household.id),
          listCategoryTree(db, household.id),
          listRules(db, household.id),
          listRecurringAnswers(db, household.id),
          listRecurringNames(db, household.id),
          listPaychecks(db, household.id),
          listTags(db, household.id),
        ]);
      return { transactions, accounts, tree, rules, answers, names, paychecks, tags };
    },
    [db, household.id, dataVersion],
    { keepPrevious: true },
  );

  // A failed load shows the page's failure (PageBoundary), not a blank page (audit F3).
  if (data.status === 'error') throw toError(data.error);
  if (data.status !== 'ready') return <Loading title="Reports" shape="report" />;
  const { transactions, accounts, tree, rules, answers, names, paychecks, tags } = data.value;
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
  // Trends always shows a year; Recurring has no period.
  const report = view.report;
  const timed = report === 'spending' || report === 'cashFlow';
  const period = timed ? view.periods[report] : 'year';
  const { from, to } = periodRange(period, anchor);
  const isCurrent = to >= today;
  const periodName = period === 'month' ? formatMonth(anchor.slice(0, 7)) : anchor.slice(0, 4);
  // Paychecks count as gross pay and deductions, and taxes paid in shares as Equity and Taxes
  // (decision 0029); Recurring and the lists of what's behind a row open the real deposits.
  const subs = tree.flatMap((g) => g.subcategories);
  const { flows, sources } = withPaychecks(transactions, paychecks, {
    currency: household.currency,
    subcategories: deductionSubcategories(subs),
  });
  const paychecksId = subs.find((s) => s.key === 'paychecks')?.id ?? null;
  const toSetUp =
    paychecks.length === 0
      ? (paycheckOffers(transactions, paychecks, paychecksId)[0] ?? null)
      : null;
  const byId = new Map(transactions.map((t) => [t.id, t]));
  const openAs = (t: Transaction): Transaction | null => {
    if (!sources.has(t.id)) return t;
    const source = sources.get(t.id);
    return source ? (byId.get(source) ?? null) : null;
  };
  const inPeriod = applyFilter(flows, { ...NO_FILTER, from, to });
  // A tag deleted since it was ticked no longer counts.
  const known = new Set(tags.map((t) => t.id));
  const filter = withoutTags(view.filters[report], (id) => !known.has(id));
  const shown = applyFilter(inPeriod, { ...filter, from: null, to: null });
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
  const everything = applyFilter(transactions, { ...filter, from: null, to: null });
  const recurring =
    view.report === 'recurring' ? findRecurring(everything, { today, answers }) : null;
  const going = recurring?.items.filter((i) => !i.stopped) ?? [];
  const filtered = isFiltered(filter);
  const change = (next: Partial<ReportView>) => {
    setSaveFailed(false);
    onViewChange({ ...view, ...next });
  };
  const setFilter = (next: TransactionFilter) => {
    change({ filters: { ...view.filters, [report]: next } });
  };
  const now = savedFrom({ ...view, filters: { ...view.filters, [report]: filter } }, report);
  const unsaved = !sameSaved(now, saved[report] ?? savedFrom(DEFAULT_REPORT, report));
  const save = async () => {
    setSaving(true);
    setSaveFailed(false);
    try {
      await onSave(report, now);
    } catch (e) {
      console.error(e);
      setSaveFailed(true);
    } finally {
      setSaving(false);
    }
  };
  const tagName = new Map(tags.map((t) => [t.id, t.name]));
  const step = (steps: number) => {
    setMonth(null);
    change({ anchor: shiftPeriod(period, anchor, steps) });
  };
  const subcategoriesOf = (categoryId: Id) =>
    tree.find(({ category }) => category.id === categoryId)?.subcategories.map((s) => s.id) ?? [];
  const subcategoryName = new Map(
    tree.flatMap(({ subcategories }) => subcategories.map((s) => [s.id, s.name] as const)),
  );
  const accountName = new Map([
    ...accounts.map((a) => [a.id, a.name] as const),
    ...paychecks.map((p) => [vestAccountId(p.id), p.name] as const),
  ]);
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
      openAs={openAs}
      onEdited={onEdited}
      onSetUpPaycheck={onSetUpPaycheck}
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
      {timed && (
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
      {view.report !== 'recurring' && (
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
        {view.report === 'recurring' ? (
          <dl className="flow-stats">
            <div>
              <dt>Per month</dt>
              <dd>
                {formatMoney(
                  minor(going.reduce((sum, i) => sum + i.perMonth, 0)),
                  household.currency,
                  { whole: true },
                )}
              </dd>
            </div>
            <div>
              <dt>Per year</dt>
              <dd>
                {formatMoney(
                  minor(going.reduce((sum, i) => sum + i.perYear, 0)),
                  household.currency,
                  { whole: true },
                )}
              </dd>
            </div>
          </dl>
        ) : view.report === 'spending' ? (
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
        <div className="report-actions">
          <button
            type="button"
            className="secondary"
            onClick={() => {
              setFiltering(true);
            }}
          >
            {filtered ? 'Filter (on)' : 'Filter'}
          </button>
          <button
            type="button"
            className="secondary"
            disabled={!unsaved || saving}
            onClick={() => void save()}
          >
            Save
          </button>
        </div>
      </div>
      {saveFailed && (
        <p className="form-error" role="alert">
          Couldn’t save. Try again.
        </p>
      )}
      {filtered && (
        <div role="status" aria-label="Filter" className="filter-line">
          <p className="small">{describeFilter(filter, subcategoryName, accountName, tagName)}</p>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              setFilter(NO_FILTER);
            }}
          >
            Clear
          </button>
        </div>
      )}

      {recurring ? (
        <RecurringReport
          db={db}
          household={household}
          tree={tree}
          rules={rules}
          transactions={everything}
          items={recurring.items}
          ask={recurring.ask}
          answers={answers}
          names={names}
          today={today}
          accountName={accountName}
          subcategoryName={subcategoryName}
          every={view.recurringEvery}
          open={view.recurringOpen}
          onChange={(next) => {
            change(next);
          }}
          onEdited={onEdited}
        />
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
          {toSetUp && onSetUpPaycheck && onPaycheckNotNow && (
            <PaycheckOfferCard
              onSetUp={() => {
                onSetUpPaycheck(null, toSetUp.id);
              }}
              onNotNow={onPaycheckNotNow}
            />
          )}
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
          tags={tags}
          transactions={view.report === 'recurring' ? transactions : inPeriod}
          filter={filter}
          today={today}
          showDates={false}
          onApply={(next) => {
            setFiltering(false);
            setFilter({ ...next, from: null, to: null });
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
