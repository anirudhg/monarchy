import type { Household } from '../domain/model';
import { accountCoverage } from '../import/coverage';
import { listAccounts } from '../storage/accounts';
import type { MonarchyDb } from '../storage/schema';
import { listImports } from '../storage/transactions';
import { formatDate, formatShortMonth, todayIso } from './format';
import { useAsync } from './useAsync';

interface Props {
  db: MonarchyDb;
  household: Household;
  dataVersion: number;
  onImport: () => void;
}

/** The Accounts tab: each account and how far its statements go, with Import one tap away. */
export function AccountsScreen({ db, household, dataVersion, onImport }: Props) {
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

  if (data.status !== 'ready') return null;

  if (data.value.length === 0) {
    return (
      <section>
        <h1>Monarchy</h1>
        <p className="muted">Know what your year costs, calmly.</p>
        <div className="card">
          <p>
            Start by importing CSV statements from Chase or Amex. Two years is a good first import.
          </p>
          <button type="button" onClick={onImport}>
            Import statements
          </button>
        </div>
      </section>
    );
  }

  return (
    <section>
      <h1>Accounts</h1>
      <ul className="plain-list">
        {data.value.map(({ account, coverage }) => {
          const missing = coverage.months.filter((m) => m.status === 'not-uploaded');
          return (
            <li key={account.id} className="card">
              <strong>{account.name}</strong>
              {coverage.uploadedThrough && (
                <p className="muted">Uploaded through {formatDate(coverage.uploadedThrough)}</p>
              )}
              {missing.length > 0 && (
                <p className="muted small">
                  Not uploaded yet: {missing.map((m) => formatShortMonth(m.month)).join(', ')}
                </p>
              )}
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
