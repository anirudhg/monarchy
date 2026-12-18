import type { Transaction } from '../domain/model';
import { formatMoney } from '../domain/money';
import { formatDate } from './format';

/** While selecting: whether a row is ticked, or null for one that can't be picked. */
export type RowSelect = { selected: boolean; onToggle: () => void } | null;

/** One transaction in a list: merchant and amount, then date, account and category. */
export function TransactionRow({
  transaction: t,
  accountName,
  categoryName,
  onOpen,
  select,
}: {
  transaction: Transaction;
  accountName: string;
  /** The sub-category's name, or Uncategorized. */
  categoryName: string;
  /** Null: the row shows but doesn't open. */
  onOpen: (() => void) | null;
  /** Set while selecting: a tap ticks the row instead of opening it. */
  select?: RowSelect | undefined;
}) {
  const content = (
    <>
      <span className="tx-main">
        <span className="tx-merchant">{t.merchant}</span>
        <span className={t.amount > 0 ? 'tx-amount incoming' : 'tx-amount'}>
          {formatMoney(t.amount, t.currency, { signed: t.amount > 0 })}
        </span>
      </span>
      <span className="tx-meta muted small">
        {formatDate(t.date)} · {accountName} · {categoryName}
      </span>
    </>
  );
  if (select !== undefined) {
    return (
      <li>
        {select ? (
          <label className="tx-row tx-pick">
            <input
              type="checkbox"
              className="tx-check"
              checked={select.selected}
              onChange={select.onToggle}
            />
            <span className="tx-body">{content}</span>
          </label>
        ) : (
          <div className="tx-row tx-pick">
            <span className="tx-check-space" />
            <span className="tx-body">{content}</span>
          </div>
        )}
      </li>
    );
  }
  return (
    <li>
      {onOpen ? (
        <button type="button" className="tx-row" onClick={onOpen}>
          {content}
        </button>
      ) : (
        <div className="tx-row">{content}</div>
      )}
    </li>
  );
}
