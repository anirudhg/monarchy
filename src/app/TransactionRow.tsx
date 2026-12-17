import type { Transaction } from '../domain/model';
import { formatMoney } from '../domain/money';
import { formatDate } from './format';

/** One transaction in a list: merchant and amount, then date, account and category. */
export function TransactionRow({
  transaction: t,
  accountName,
  categoryName,
  onOpen,
}: {
  transaction: Transaction;
  accountName: string;
  /** The sub-category's name, or Uncategorized. */
  categoryName: string;
  /** Null: the row shows but doesn't open. */
  onOpen: (() => void) | null;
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
