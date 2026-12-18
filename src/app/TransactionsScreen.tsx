import { useState, type ReactNode } from 'react';
import type { Household, Id, Transaction } from '../domain/model';
import { formatMoney } from '../domain/money';
import {
  applyFilter,
  isFiltered,
  searchTransactions,
  NO_FILTER,
  sortTransactions,
  totalOf,
  withoutTags,
  type TransactionFilter,
  type TransactionSort,
} from '../domain/transactionFilter';
import { monthOf } from '../import/dates';
import { listAccounts } from '../storage/accounts';
import { countAskable } from '../storage/ai';
import { listCategoryTree } from '../storage/households';
import { listRules } from '../storage/rules';
import { listTags } from '../storage/tags';
import type { MonarchyDb } from '../storage/schema';
import { getSettingsSummary } from '../storage/settings';
import { listTransactions } from '../storage/transactions';
import { AiOfferCard } from './AiOffer';
import { FilterSheet } from './FilterSheet';
import { filterButtonText } from './filterText';
import { formatMonth, todayIso } from './format';
import { TransactionRow } from './TransactionRow';
import { TransactionSheet } from './TransactionSheet';
import { toError, useAsync } from './useAsync';
import { Loading } from './Loading';
import { SelectBar, SelectButtons, selecting, useSelection } from './Selection';

const MONTHS_PER_PAGE = 3;
/** When sorted by amount there are no months: this many rows at a time. */
const ROWS_PER_PAGE = 100;

/** How the list is filtered and sorted. Kept by the app while it's open. */
export interface TransactionView {
  filter: TransactionFilter;
  sort: TransactionSort;
  /** Typed in the search field: merchants and bank descriptions. */
  search: string;
}

export const DEFAULT_VIEW: TransactionView = { filter: NO_FILTER, sort: 'newest', search: '' };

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
  /** Turns AI on (setting up a key first if needed) and runs it. */
  onTurnOnAi: () => void;
  /** "Not now" on the AI offer, until the app is reopened; null once answered. */
  onAiNotNow: (() => void) | null;
  /** After a transaction is changed: reloads this list, and screens open underneath it. */
  onEdited: () => void;
  /** Sets up a paycheck from a deposit, or updates one (templateId). */
  onSetUpPaycheck?: (templateId: Id | null, depositId: Id) => void;
  /** An account's page: titled with its name (as it was when opened, until loaded). */
  account?: { id: Id; name: string } | undefined;
  /** Under the title: an account's Edit account. */
  titleAction?: ReactNode;
}

export function TransactionsScreen({
  db,
  household,
  dataVersion,
  view,
  onViewChange,
  onStartAi,
  onTurnOnAi,
  onAiNotNow,
  onEdited,
  onSetUpPaycheck,
  account,
  titleAction,
}: Props) {
  const [monthsShown, setMonthsShown] = useState(MONTHS_PER_PAGE);
  const [rowsShown, setRowsShown] = useState(ROWS_PER_PAGE);
  const [filtering, setFiltering] = useState(false);
  const [editing, setEditing] = useState<Transaction | null>(null);
  const selection = useSelection();
  const data = useAsync(
    async () => {
      const [transactions, accounts, tree, rules, askable, settings, tags] = await Promise.all([
        listTransactions(db, household.id),
        listAccounts(db, household.id),
        listCategoryTree(db, household.id),
        listRules(db, household.id),
        countAskable(db, household.id),
        getSettingsSummary(db, household.id),
        listTags(db, household.id),
      ]);
      const tagName = new Map(tags.map((t) => [t.id, t.name]));
      const accountName = new Map(accounts.map((a) => [a.id, a.name]));
      const subcategoryName = new Map(
        tree.flatMap(({ subcategories }) => subcategories.map((s) => [s.id, s.name] as const)),
      );
      const aiOn = settings.aiEnabled && settings.keyHint !== null;
      return {
        transactions,
        accountName,
        subcategoryName,
        tree,
        rules,
        askable,
        aiOn,
        tags,
        tagName,
      };
    },
    [db, household.id, dataVersion],
    { keepPrevious: true },
  );

  // A failed load shows the page's failure (PageBoundary), not a blank page (audit F3).
  if (data.status === 'error') throw toError(data.error);
  const loadingTitle = account?.name ?? 'Transactions';
  if (data.status !== 'ready') return <Loading title={loadingTitle} shape="transactions" />;
  const { transactions, accountName, subcategoryName, tree, rules, askable, aiOn, tags, tagName } =
    data.value;
  const title = account ? (accountName.get(account.id) ?? account.name) : 'Transactions';

  if (transactions.length === 0) {
    return (
      <section>
        <h1>{title}</h1>
        {titleAction}
        <p className="muted">Nothing here yet. Imported transactions will show up here.</p>
      </section>
    );
  }

  // A tag deleted since it was ticked no longer counts.
  const filter = withoutTags(view.filter, (id) => !tagName.has(id));
  const shown = sortTransactions(
    searchTransactions(applyFilter(transactions, filter), view.search),
    view.sort,
  );
  const searching = view.search.trim() !== '';
  const byDate = view.sort === 'newest' || view.sort === 'oldest';
  const byMonth = new Map<string, Transaction[]>();
  for (const t of shown) {
    const month = monthOf(t.date);
    const list = byMonth.get(month) ?? [];
    list.push(t);
    byMonth.set(month, list);
  }
  const months = [...byMonth.keys()];
  const filtered = isFiltered(filter);
  const select = selecting(selection, shown);
  const change = (next: TransactionView) => {
    setMonthsShown(MONTHS_PER_PAGE);
    setRowsShown(ROWS_PER_PAGE);
    onViewChange(next);
  };

  const row = (t: Transaction) => (
    <TransactionRow
      key={t.id}
      transaction={t}
      accountName={accountName.get(t.accountId) ?? 'Account'}
      categoryName={
        t.subcategoryId ? (subcategoryName.get(t.subcategoryId) ?? 'Category') : 'Uncategorized'
      }
      onOpen={() => {
        setEditing(t);
      }}
      select={select.row(t)}
    />
  );

  return (
    <section>
      <h1>{title}</h1>
      {titleAction}
      {/* The app works best with AI on, so it's asked here too (decision 0022). */}
      {askable > 0 && !aiOn && onAiNotNow && (
        <AiOfferCard count={askable} onTurnOn={onTurnOnAi} onNotNow={onAiNotNow} />
      )}
      {askable > 0 && aiOn && (
        <div className="card">
          <p>
            <strong>{askable.toLocaleString()} uncategorized AI hasn’t tried yet</strong>
          </p>
          <button type="button" onClick={onStartAi}>
            Categorize with AI
          </button>
        </div>
      )}
      <input
        type="search"
        className="tx-search"
        aria-label="Search transactions"
        placeholder="Search merchants and descriptions"
        autoComplete="off"
        enterKeyHint="search"
        value={view.search}
        onChange={(event) => {
          change({ ...view, search: event.target.value });
        }}
      />
      <div className="list-controls">
        <button
          type="button"
          className="secondary"
          onClick={() => {
            setFiltering(true);
          }}
        >
          {filterButtonText(filter, tree)}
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
        <SelectButtons selection={select} />
      </div>
      {(filtered || searching) && (
        <div role="status" aria-label="Filter" className="filter-line">
          {/* What's left, not what the filter is: the Filter button counts that. */}
          <p className="small muted">
            {shown.length.toLocaleString()} {shown.length === 1 ? 'transaction' : 'transactions'} ·{' '}
            {formatMoney(totalOf(shown), household.currency, { signed: true })}
          </p>
          {filtered && (
            <button
              type="button"
              className="link-button"
              onClick={() => {
                change({ ...view, filter: NO_FILTER });
              }}
            >
              Clear
            </button>
          )}
        </div>
      )}
      {shown.length === 0 && <p className="muted">No transactions match.</p>}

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
      {select.on && (
        <SelectBar
          db={db}
          household={household}
          tree={tree}
          selection={select}
          onEdited={onEdited}
        />
      )}
      {filtering && (
        <FilterSheet
          tree={tree}
          accounts={[...accountName].map(([id, name]) => ({ id, name }))}
          tags={tags}
          transactions={transactions}
          filter={filter}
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
            if (changed) onEdited();
          }}
          onSetUpPaycheck={onSetUpPaycheck}
        />
      )}
    </section>
  );
}
