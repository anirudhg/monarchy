import { useState } from 'react';
import type { Household, Id, Transaction } from '../domain/model';
import { formatMoney } from '../domain/money';
import {
  applyFilter,
  isFiltered,
  NO_FILTER,
  sortTransactions,
  totalOf,
  type TransactionFilter,
  type TransactionSort,
} from '../domain/transactionFilter';
import { monthOf } from '../import/dates';
import { listAccounts } from '../storage/accounts';
import { countAskable } from '../storage/ai';
import { listCategoryTree } from '../storage/households';
import { listRules } from '../storage/rules';
import type { MonarchyDb } from '../storage/schema';
import { listTransactions } from '../storage/transactions';
import { FilterSheet } from './FilterSheet';
import { formatDate, formatMonth, todayIso } from './format';
import { TransactionSheet } from './TransactionSheet';
import { useAsync } from './useAsync';

const MONTHS_PER_PAGE = 3;
/** When sorted by amount there are no months: this many rows at a time. */
const ROWS_PER_PAGE = 100;

/** How the list is filtered and sorted. Kept by the app while it's open. */
export interface TransactionView {
  filter: TransactionFilter;
  sort: TransactionSort;
}

export const DEFAULT_VIEW: TransactionView = { filter: NO_FILTER, sort: 'newest' };

const SORTS: readonly (readonly [TransactionSort, string])[] = [
  ['newest', 'Newest first'],
  ['oldest', 'Oldest first'],
  ['largest', 'Largest amount'],
  ['smallest', 'Smallest amount'],
];

interface Props {
  db: MonarchyDb;
  household: Household;
  dataVersion: number;
  view: TransactionView;
  onViewChange: (view: TransactionView) => void;
  /** Runs AI once (setting up a key first if needed), without turning AI on. */
  onStartAi: () => void;
}

export function TransactionsScreen({
  db,
  household,
  dataVersion,
  view,
  onViewChange,
  onStartAi,
}: Props) {
  const [monthsShown, setMonthsShown] = useState(MONTHS_PER_PAGE);
  const [rowsShown, setRowsShown] = useState(ROWS_PER_PAGE);
  const [filtering, setFiltering] = useState(false);
  const [editing, setEditing] = useState<Transaction | null>(null);
  // Bumped after an edit, to reload without losing the list.
  const [version, setVersion] = useState(0);
  const data = useAsync(
    async () => {
      const [transactions, accounts, tree, rules, askable] = await Promise.all([
        listTransactions(db, household.id),
        listAccounts(db, household.id),
        listCategoryTree(db, household.id),
        listRules(db, household.id),
        countAskable(db, household.id),
      ]);
      const accountName = new Map(accounts.map((a) => [a.id, a.name]));
      const subcategoryName = new Map(
        tree.flatMap(({ subcategories }) => subcategories.map((s) => [s.id, s.name] as const)),
      );
      return { transactions, accountName, subcategoryName, tree, rules, askable };
    },
    [db, household.id, dataVersion, version],
    { keepPrevious: true },
  );

  if (data.status !== 'ready') return null;
  const { transactions, accountName, subcategoryName, tree, rules, askable } = data.value;

  if (transactions.length === 0) {
    return (
      <section>
        <h1>Transactions</h1>
        <p className="muted">Nothing here yet. Imported transactions will show up here.</p>
      </section>
    );
  }

  const shown = sortTransactions(applyFilter(transactions, view.filter), view.sort);
  const byDate = view.sort === 'newest' || view.sort === 'oldest';
  const byMonth = new Map<string, Transaction[]>();
  for (const t of shown) {
    const month = monthOf(t.date);
    const list = byMonth.get(month) ?? [];
    list.push(t);
    byMonth.set(month, list);
  }
  const months = [...byMonth.keys()];
  const filtered = isFiltered(view.filter);
  const change = (next: TransactionView) => {
    setMonthsShown(MONTHS_PER_PAGE);
    setRowsShown(ROWS_PER_PAGE);
    onViewChange(next);
  };

  const row = (t: Transaction) => (
    <li key={t.id}>
      <button
        type="button"
        className="tx-row"
        onClick={() => {
          setEditing(t);
        }}
      >
        <span className="tx-main">
          <span className="tx-merchant">{t.merchant}</span>
          <span className={t.amount > 0 ? 'tx-amount incoming' : 'tx-amount'}>
            {formatMoney(t.amount, t.currency, { signed: t.amount > 0 })}
          </span>
        </span>
        <span className="tx-meta muted small">
          {formatDate(t.date)} · {accountName.get(t.accountId) ?? 'Account'} ·{' '}
          {t.subcategoryId ? (subcategoryName.get(t.subcategoryId) ?? 'Category') : 'Uncategorized'}
        </span>
      </button>
    </li>
  );

  return (
    <section>
      <h1>Transactions</h1>
      {askable > 0 && (
        <div className="ai-line">
          <span className="muted small">
            {askable.toLocaleString()} uncategorized AI hasn’t tried yet
          </span>
          <button type="button" className="secondary" onClick={onStartAi}>
            Categorize with AI
          </button>
        </div>
      )}
      <div className="list-controls">
        <button
          type="button"
          className="secondary"
          onClick={() => {
            setFiltering(true);
          }}
        >
          {filtered ? 'Filter (on)' : 'Filter'}
        </button>
        <select
          aria-label="Sort"
          value={view.sort}
          onChange={(event) => {
            const sort = SORTS.find(([value]) => value === event.target.value)?.[0];
            if (sort) change({ ...view, sort });
          }}
        >
          {SORTS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
      {filtered && (
        <div role="status" aria-label="Filter" className="filter-line">
          <p className="small">
            {describeFilter(view.filter, subcategoryName, accountName)}
            <br />
            <span className="muted">
              {shown.length.toLocaleString()} {shown.length === 1 ? 'transaction' : 'transactions'}{' '}
              · {formatMoney(totalOf(shown), household.currency, { signed: true })}
            </span>
          </p>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              change({ ...view, filter: NO_FILTER });
            }}
          >
            Clear
          </button>
        </div>
      )}
      {shown.length === 0 && <p className="muted">No transactions match this filter.</p>}

      {byDate ? (
        <>
          {months.slice(0, monthsShown).map((month) => (
            <div key={month}>
              <h2 className="section-title">{formatMonth(month)}</h2>
              <ul className="plain-list transactions">{(byMonth.get(month) ?? []).map(row)}</ul>
            </div>
          ))}
          {monthsShown < months.length && (
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setMonthsShown((n) => n + MONTHS_PER_PAGE);
              }}
            >
              {view.sort === 'newest' ? 'Show earlier months' : 'Show later months'}
            </button>
          )}
        </>
      ) : (
        <>
          <ul className="plain-list transactions">{shown.slice(0, rowsShown).map(row)}</ul>
          {rowsShown < shown.length && (
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setRowsShown((n) => n + ROWS_PER_PAGE);
              }}
            >
              Show more
            </button>
          )}
        </>
      )}
      {filtering && (
        <FilterSheet
          tree={tree}
          accounts={[...accountName].map(([id, name]) => ({ id, name }))}
          transactions={transactions}
          filter={view.filter}
          today={todayIso()}
          onApply={(filter) => {
            setFiltering(false);
            change({ ...view, filter });
          }}
          onClose={() => {
            setFiltering(false);
          }}
        />
      )}
      {editing && (
        <TransactionSheet
          db={db}
          household={household}
          tree={tree}
          rules={rules}
          transaction={editing}
          accountName={accountName.get(editing.accountId) ?? 'Account'}
          onClose={(changed) => {
            setEditing(null);
            if (changed) setVersion((v) => v + 1);
          }}
        />
      )}
    </section>
  );
}

/** "Groceries, Coffee Shops and 2 more · Nov 1, 2026 – Dec 31, 2026". */
function describeFilter(
  filter: TransactionFilter,
  subcategoryName: ReadonlyMap<Id, string>,
  accountName: ReadonlyMap<Id, string>,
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
  if (filter.from !== null && filter.to !== null) {
    parts.push(`${formatDate(filter.from)} – ${formatDate(filter.to)}`);
  } else if (filter.from !== null) {
    parts.push(`From ${formatDate(filter.from)}`);
  } else if (filter.to !== null) {
    parts.push(`Until ${formatDate(filter.to)}`);
  }
  return parts.join(' · ');
}
