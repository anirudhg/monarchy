import { useState, type SyntheticEvent } from 'react';
import type { Household, Id } from '../domain/model';
import {
  AccountChangeError,
  accountContents,
  removeAccount,
  renameAccount,
} from '../storage/accounts';
import type { MonarchyDb } from '../storage/schema';
import { Sheet } from './Sheet';
import { useAsync } from './useAsync';

const plural = (count: number, one: string) =>
  `${count.toLocaleString()} ${one}${count === 1 ? '' : 's'}`;

/**
 * "Edit account" under an account's name on its page: a sheet to rename the account, with
 * "Remove account" set apart at its end. Not "Edit" in the bar at the top, which on iOS edits
 * the list below. Removing says what goes with it before anything is removed (decision 0025).
 */
export function EditAccount({
  db,
  household,
  accountId,
  onRenamed,
  onRemoved,
}: {
  db: MonarchyDb;
  household: Household;
  accountId: Id;
  onRenamed: () => void;
  onRemoved: () => void;
}) {
  const [step, setStep] = useState<'closed' | 'edit' | 'remove'>('closed');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const data = useAsync(
    async () => {
      const [account, contents] = await Promise.all([
        db.get('accounts', accountId),
        accountContents(db, household.id, accountId),
      ]);
      return account?.householdId === household.id ? { name: account.name, ...contents } : null;
    },
    // Read again each time it opens, keeping the button in place meanwhile.
    [db, household.id, accountId, step === 'closed'],
    { keepPrevious: true },
  );
  const found = data.status === 'ready' ? data.value : null;
  if (!found) return null;

  const close = () => {
    setStep('closed');
    setError(null);
    setBusy(false);
  };

  async function run(change: () => Promise<void>, then: () => void) {
    setBusy(true);
    setError(null);
    try {
      await change();
      close();
      then();
    } catch (e) {
      if (!(e instanceof AccountChangeError)) console.error(e);
      setError(
        e instanceof AccountChangeError ? e.message : 'Something went wrong. Nothing was changed.',
      );
      setBusy(false);
    }
  }

  function save(event: SyntheticEvent) {
    event.preventDefault();
    void run(() => renameAccount(db, household.id, accountId, name), onRenamed);
  }

  const problem = error && (
    <p className="form-error" role="alert">
      {error}
    </p>
  );

  return (
    <>
      <button
        type="button"
        className="link-button title-action"
        onClick={() => {
          setName(found.name);
          setStep('edit');
        }}
      >
        Edit account
      </button>
      {step === 'edit' && (
        <Sheet title={found.name} onClose={close}>
          <form onSubmit={save}>
            <label className="field">
              <span className="muted small">Name</span>
              <input
                value={name}
                autoComplete="off"
                onChange={(e) => {
                  setName(e.target.value);
                }}
              />
            </label>
            {problem}
            <button type="submit" disabled={busy || name.trim() === found.name}>
              Save
            </button>
            <button type="button" className="secondary" onClick={close}>
              Cancel
            </button>
          </form>
          <div className="sheet-section">
            <button
              type="button"
              className="link-button danger"
              onClick={() => {
                setError(null);
                setStep('remove');
              }}
            >
              Remove account
            </button>
          </div>
        </Sheet>
      )}
      {step === 'remove' && (
        <Sheet title={`Remove ${found.name}?`} onClose={close}>
          <p>
            Its {plural(found.transactions, 'transaction')} and {plural(found.imports, 'import')} go
            too. Rules and categories stay.
          </p>
          {problem}
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(() => removeAccount(db, household.id, accountId), onRemoved)}
          >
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
