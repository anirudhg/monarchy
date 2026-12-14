import { useState } from 'react';
import type { CategoryTree } from '../domain/categories';
import type { Household, Id, Rule, Transaction } from '../domain/model';
import type { MonarchyDb } from '../storage/schema';
import { TransactionRow } from './TransactionRow';
import { TransactionSheet } from './TransactionSheet';

const PAGE = 10;

/**
 * A short list of transactions inside another screen, a page at a time. A row opens the
 * transaction sheet over the screen, so you stay where you are.
 */
export function TransactionList({
  db,
  household,
  tree,
  rules,
  transactions,
  accountName,
  subcategoryName,
  onEdited,
}: {
  db: MonarchyDb;
  household: Household;
  tree: readonly CategoryTree[];
  rules: readonly Rule[];
  /** In the order to show them. */
  transactions: readonly Transaction[];
  accountName: ReadonlyMap<Id, string>;
  subcategoryName: ReadonlyMap<Id, string>;
  onEdited: () => void;
}) {
  const [shown, setShown] = useState(PAGE);
  const [editing, setEditing] = useState<Transaction | null>(null);
  return (
    <>
      <ul className="plain-list transactions" aria-label="Transactions">
        {transactions.slice(0, shown).map((t) => (
          <TransactionRow
            key={t.id}
            transaction={t}
            accountName={accountName.get(t.accountId) ?? 'Account'}
            categoryName={
              t.subcategoryId
                ? (subcategoryName.get(t.subcategoryId) ?? 'Category')
                : 'Uncategorized'
            }
            onOpen={() => {
              setEditing(t);
            }}
          />
        ))}
      </ul>
      {transactions.length > shown && (
        <button
          type="button"
          className="secondary"
          onClick={() => {
            setShown(shown + PAGE);
          }}
        >
          Show more
        </button>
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
        />
      )}
    </>
  );
}
