import type { ReactNode } from 'react';
import type { Household, Id } from '../domain/model';
import { accountCoverage } from '../import/coverage';
import { listAccounts } from '../storage/accounts';
import type { MonarchyDb } from '../storage/schema';
import { listImports } from '../storage/transactions';
import { BankLogo } from './BankLogo';
import { formatDate, formatShortMonth, todayIso } from './format';
import { toError, useAsync } from './useAsync';
import { Loading } from './Loading';

interface Props {
  db: MonarchyDb;
  household: Household;
  dataVersion: number;
  onImport: () => void;
  /** Opens "Get statements". */
  onGuide: () => void;
  /** Putting Monarchy on the Home Screen, at the top until it's there. */
  install: ReactNode;
  /** Opens Transactions for one account. */
  onOpenAccount: (accountId: Id, name: string) => void;
}

/** The Accounts tab: each account and how far its statements go, with Import one tap away. */
export function AccountsScreen({
  db,
  household,
  dataVersion,
  onImport,
  onGuide,
  install,
  onOpenAccount,
}: Props) {
  const data = useAsync(async () => {
    const [accounts, imports] = await Promise.all([
      listAccounts(db, household.id),
      listImports(db, household.id),
    ]);
    const today = todayIso();
    return accounts.map((account) => ({
      account,
      coverage: accountCoverage(
        imports.filter((i) => i.accountId === account.id),
        today,
      ),
    }));
  }, [db, household.id, dataVersion]);

  // A failed load shows the page's failure (PageBoundary), not a blank page (audit F3).
  if (data.status === 'error') throw toError(data.error);
  if (data.status !== 'ready') return <Loading shape="accounts" />;

  if (data.value.length === 0) {
    return (
      <section>
        <h1>Monarchy</h1>
        {install}
        <div className="card">
          <p>Import CSV statements from your bank, ideally the last 2 years.</p>
          <button type="button" onClick={onImport}>
            Import statements
          </button>
          <button type="button" className="secondary" onClick={onGuide}>
            How to get statements
          </button>
        </div>
      </section>
    );
  }

  return (
    <section>
      <h1>Accounts</h1>
      {install}
      <ul className="plain-list">
        {data.value.map(({ account, coverage }) => {
          const missing = coverage.months.filter((m) => m.status === 'not-uploaded');
          return (
            <li key={account.id}>
              <button
                type="button"
                className="card account-card"
                onClick={() => {
                  onOpenAccount(account.id, account.name);
                }}
              >
                <BankLogo institution={account.institution} name={account.name} />
                <strong>{account.name}</strong>
                {coverage.uploadedThrough && (
                  <span className="muted">
                    Uploaded through {formatDate(coverage.uploadedThrough)}
                  </span>
                )}
                {missing.length > 0 && (
                  <span className="muted small">
                    Not uploaded yet: {missing.map((m) => formatShortMonth(m.month)).join(', ')}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
      <button type="button" className="secondary" onClick={onImport}>
        Import more statements
      </button>
    </section>
  );
}
