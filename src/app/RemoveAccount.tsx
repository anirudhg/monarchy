import { useState } from 'react';
import type { Household, Id } from '../domain/model';
import { accountContents, removeAccount } from '../storage/accounts';
import type { MonarchyDb } from '../storage/schema';
import { Sheet } from './Sheet';
import { useAsync } from './useAsync';

const plural = (count: number, one: string) =>
  `${count.toLocaleString()} ${one}${count === 1 ? '' : 's'}`;

/**
 * "Remove account", at the end of an account's transactions: a text button set apart, then a
 * sheet that says what goes with it before anything is removed (decision 0025).
 */
export function RemoveAccount({
  db,
  household,
  accountId,
  onRemoved,
}: {
  db: MonarchyDb;
  household: Household;
  accountId: Id;
  onRemoved: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const data = useAsync(
    async () => {
      const [account, contents] = await Promise.all([
        db.get('accounts', accountId),
        accountContents(db, household.id, accountId),
      ]);
      return account?.householdId === household.id ? { name: account.name, ...contents } : null;
      // Counted again each time it's asked, keeping the button in place meanwhile.
    },
    [db, household.id, accountId, asking],
    { keepPrevious: true },
  );
  const found = data.status === 'ready' ? data.value : null;
  if (!found) return null;

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await removeAccount(db, household.id, accountId);
      onRemoved();
    } catch (e) {
      console.error(e);
      setError('Couldn’t remove it. Nothing was changed.');
      setBusy(false);
    }
  }

  const close = () => {
    setAsking(false);
    setError(null);
  };

  return (
    <>
      <button
        type="button"
        className="link-button danger"
        onClick={() => {
          setAsking(true);
        }}
      >
        Remove account
      </button>
      {asking && (
        <Sheet title={`Remove ${found.name}?`} onClose={close}>
          <p>
            Its {plural(found.transactions, 'transaction')} and {plural(found.imports, 'import')} go
            too. Rules and categories stay.
          </p>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button type="button" disabled={busy} onClick={() => void remove()}>
            Remove account
          </button>
          <button type="button" className="secondary" onClick={close}>
            Cancel
          </button>
        </Sheet>
      )}
    </>
  );
}
