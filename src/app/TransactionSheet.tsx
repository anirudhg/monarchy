import { useState } from 'react';
import type { CategoryTree } from '../domain/categories';
import type { Household, Id, Transaction } from '../domain/model';
import { formatMoney } from '../domain/money';
import { CategoryChangeError, setTransactionCategory } from '../storage/categories';
import type { MonarchyDb } from '../storage/schema';
import { CategorySelect } from './CategorySelect';
import { formatDate } from './format';
import { Sheet } from './Sheet';

interface Props {
  db: MonarchyDb;
  household: Household;
  tree: readonly CategoryTree[];
  transaction: Transaction;
  accountName: string;
  onClose: (changed: boolean) => void;
}

export function TransactionSheet({
  db,
  household,
  tree,
  transaction: t,
  accountName,
  onClose,
}: Props) {
  const [choice, setChoice] = useState<Id | null>(t.subcategoryId);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      await setTransactionCategory(db, household.id, t.id, choice);
      onClose(true);
    } catch (e) {
      if (!(e instanceof CategoryChangeError)) console.error(e);
      setError(
        e instanceof CategoryChangeError ? e.message : 'Something went wrong. Nothing was changed.',
      );
      setBusy(false);
    }
  };

  return (
    <Sheet
      title={t.merchant}
      onClose={() => {
        onClose(false);
      }}
    >
      <p className="tx-sheet-amount">
        {formatMoney(t.amount, t.currency, { signed: t.amount > 0 })}
      </p>
      <p className="muted small">
        {formatDate(t.date)} · {accountName}
      </p>
      <p className="muted small tx-description">
        On the statement: {t.description}
        {t.bankCategory && <> · Bank category: {t.bankCategory}</>}
      </p>
      <CategorySelect label="Category" tree={tree} value={choice} onChange={setChoice} allowNone />
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <button
        type="button"
        disabled={busy || choice === t.subcategoryId}
        onClick={() => void save()}
      >
        Save
      </button>
      <button
        type="button"
        className="secondary"
        onClick={() => {
          onClose(false);
        }}
      >
        Cancel
      </button>
    </Sheet>
  );
}
