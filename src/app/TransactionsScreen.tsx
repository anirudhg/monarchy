import { useState } from 'react';
import type { Household, Transaction } from '../domain/model';
import { formatMoney } from '../domain/money';
import { monthOf } from '../import/dates';
import { listAccounts } from '../storage/accounts';
import { listCategoryTree } from '../storage/households';
import type { MonarchyDb } from '../storage/schema';
import { listTransactions } from '../storage/transactions';
import { formatDate, formatMonth } from './format';
import { useAsync } from './useAsync';

const MONTHS_PER_PAGE = 3;

interface Props {
  db: MonarchyDb;
  household: Household;
  dataVersion: number;
}

export function TransactionsScreen({ db, household, dataVersion }: Props) {
  const [monthsShown, setMonthsShown] = useState(MONTHS_PER_PAGE);
  const data = useAsync(async () => {
    const [transactions, accounts, tree] = await Promise.all([
      listTransactions(db, household.id),
      listAccounts(db, household.id),
      listCategoryTree(db, household.id),
    ]);
    const accountName = new Map(accounts.map((a) => [a.id, a.name]));
    const subcategoryName = new Map(
      tree.flatMap(({ subcategories }) => subcategories.map((s) => [s.id, s.name] as const)),
    );
    return { transactions, accountName, subcategoryName };
  }, [db, household.id, dataVersion]);

  if (data.status !== 'ready') return null;
  const { transactions, accountName, subcategoryName } = data.value;

  if (transactions.length === 0) {
    return (
      <section>
        <h1>Transactions</h1>
        <p className="muted">Nothing here yet. Imported transactions will show up here.</p>
      </section>
    );
  }

  const byMonth = new Map<string, Transaction[]>();
  for (const t of transactions) {
    const month = monthOf(t.date);
    const list = byMonth.get(month) ?? [];
    list.push(t);
    byMonth.set(month, list);
  }
  const months = [...byMonth.keys()];

  return (
    <section>
      <h1>Transactions</h1>
      {months.slice(0, monthsShown).map((month) => (
        <div key={month}>
          <h2 className="section-title">{formatMonth(month)}</h2>
          <ul className="plain-list transactions">
            {(byMonth.get(month) ?? []).map((t) => (
              <li key={t.id}>
                <div className="tx-main">
                  <span className="tx-merchant">{t.merchant}</span>
                  <span className={t.amount > 0 ? 'tx-amount incoming' : 'tx-amount'}>
                    {formatMoney(t.amount, t.currency, { signed: t.amount > 0 })}
                  </span>
                </div>
                <div className="tx-meta muted small">
                  {formatDate(t.date)} · {accountName.get(t.accountId) ?? 'Account'} ·{' '}
                  {t.subcategoryId
                    ? (subcategoryName.get(t.subcategoryId) ?? 'Category')
                    : 'Uncategorized'}
                </div>
              </li>
            ))}
          </ul>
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
          Show earlier months
        </button>
      )}
    </section>
  );
}
