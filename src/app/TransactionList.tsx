import { useState } from 'react';
import type { CategoryTree } from '../domain/categories';
import type { Household, Id, Rule, Transaction } from '../domain/model';
import { monthOf } from '../import/dates';
import type { MonarchyDb } from '../storage/schema';
import { formatMonth } from './format';
import { SelectBar, SelectButtons, selecting, useSelection } from './Selection';
import { TransactionRow } from './TransactionRow';
import { TransactionSheet } from './TransactionSheet';

const PAGE = 10;

/**
 * A short list of transactions inside another screen, a page at a time, under month headings
 * as on the Transactions tab. A row opens the transaction sheet over the screen, so you stay
 * where you are.
 */
export function TransactionList({
  db,
  household,
  tree,
  rules,
  transactions,
  accountName,
  subcategoryName,
  openAs = (t) => t,
  onEdited,
  onSetUpPaycheck,
}: {
  db: MonarchyDb;
  household: Household;
  tree: readonly CategoryTree[];
  rules: readonly Rule[];
  /** In the order to show them. */
  transactions: readonly Transaction[];
  accountName: ReadonlyMap<Id, string>;
  subcategoryName: ReadonlyMap<Id, string>;
  /**
   * The transaction a row opens: a paycheck's deduction opens the deposit itself. Null: the row
   * doesn't open, like a share vest's, which no bank account has.
   */
  openAs?: (t: Transaction) => Transaction | null;
  onEdited: () => void;
  onSetUpPaycheck?: ((templateId: Id | null, depositId: Id) => void) | undefined;
}) {
  const [shown, setShown] = useState(PAGE);
  const [editing, setEditing] = useState<Transaction | null>(null);
  // Only bank transactions: not a paycheck's gross, deductions or shares, worked out from it.
  const select = selecting(useSelection(), transactions, (t) => openAs(t) === t);
  const byMonth = new Map<string, Transaction[]>();
  for (const t of transactions.slice(0, shown)) {
    const month = monthOf(t.date);
    byMonth.set(month, [...(byMonth.get(month) ?? []), t]);
  }
  return (
    <>
      <div className="list-controls">
        <SelectButtons selection={select} />
      </div>
      {[...byMonth].map(([month, rows]) => (
        <div key={month}>
          {/* Under the report's own heading. */}
          <h3 className="section-title">{formatMonth(month)}</h3>
          <ul className="plain-list transactions" aria-label="Transactions">
            {rows.map((t) => {
              const opens = openAs(t);
              return (
                <TransactionRow
                  key={t.id}
                  transaction={t}
                  accountName={accountName.get(t.accountId) ?? 'Account'}
                  categoryName={
                    t.subcategoryId
                      ? (subcategoryName.get(t.subcategoryId) ?? 'Category')
                      : 'Uncategorized'
                  }
                  onOpen={
                    opens &&
                    (() => {
                      setEditing(opens);
                    })
                  }
                  select={select.row(t)}
                />
              );
            })}
          </ul>
        </div>
      ))}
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
      {select.on && (
        <SelectBar
          db={db}
          household={household}
          tree={tree}
          selection={select}
          onEdited={onEdited}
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
    </>
  );
}
