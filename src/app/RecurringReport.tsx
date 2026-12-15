import { useState } from 'react';
import type { CategoryTree } from '../domain/categories';
import type { Household, Id, IsoDate, Rule, Transaction } from '../domain/model';
import { formatMoney, minor, type Minor } from '../domain/money';
import type { Every, Recurring } from '../domain/recurring';
import { sortTransactions } from '../domain/transactionFilter';
import { saveRecurringAnswer } from '../storage/recurring';
import type { MonarchyDb } from '../storage/schema';
import { formatDay, formatMonthName, formatShortMonth, formatWeekday } from './format';
import { TransactionList } from './TransactionList';

const EVERY: Record<Every, string> = {
  week: 'Weekly',
  twoWeeks: 'Every 2 weeks',
  month: 'Monthly',
  year: 'Yearly',
};

/** "3rd" for 3. */
function ordinal(day: number): string {
  const tens = day % 100;
  const suffix = tens >= 11 && tens <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][day % 10] ?? 'th');
  return `${String(day)}${suffix}`;
}

/** "Month, around the 3rd": when it's charged. */
function when(item: Recurring): string {
  if (item.every === 'week') return `Week, on ${formatWeekday(item.last)}s`;
  if (item.every === 'twoWeeks') return `2 weeks, on ${formatWeekday(item.last)}s`;
  if (item.every === 'year') return `Year, around ${formatDay(item.last)}`;
  return `Month, around the ${ordinal(Number(item.last.slice(8, 10)))}`;
}

type Group = 'next' | 'subscriptions' | 'bills' | 'yearly' | 'stopped';

/**
 * Recurring (decision 0021): what charges on a schedule, found in your transactions. New ones
 * that aren't clear are asked about once, in a card at the top. Then what's due in the next
 * 30 days, subscriptions, bills, yearly charges, and ones that stopped. Tapping a row shows
 * its details and charges right under it, as the other reports do.
 */
export function RecurringReport({
  db,
  household,
  tree,
  rules,
  transactions,
  items,
  ask,
  today,
  accountName,
  subcategoryName,
  onEdited,
}: {
  db: MonarchyDb;
  household: Household;
  tree: readonly CategoryTree[];
  rules: readonly Rule[];
  transactions: readonly Transaction[];
  items: readonly Recurring[];
  ask: readonly Recurring[];
  today: IsoDate;
  accountName: ReadonlyMap<Id, string>;
  subcategoryName: ReadonlyMap<Id, string>;
  onEdited: () => void;
}) {
  // The row opened, as "<group>:<merchant key>": a merchant can be in two groups.
  const [open, setOpen] = useState<string | null>(null);
  const money = (amount: Minor, steady = true) =>
    steady
      ? formatMoney(amount, household.currency)
      : `about ${formatMoney(amount, household.currency, { whole: true })}`;
  const whole = (amount: Minor) => formatMoney(amount, household.currency, { whole: true });
  const monthName = (month: string) =>
    month.slice(0, 4) === today.slice(0, 4) ? formatMonthName(month) : formatShortMonth(month);
  const answer = async (item: Recurring, recurring: boolean) => {
    await saveRecurringAnswer(db, household.id, item.merchant, recurring);
    setOpen(null);
    onEdited();
  };

  const inAMonth = new Date(Date.parse(`${today}T00:00:00Z`) + 30 * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const going = items.filter((i) => !i.stopped);
  const groups: [Group, string, Recurring[], (i: Recurring) => string][] = [
    [
      'next',
      'Next 30 days',
      going
        .filter((i) => i.next >= today && i.next <= inAMonth)
        .sort((a, b) => a.next.localeCompare(b.next)),
      (i) => `${formatDay(i.next)} · ${EVERY[i.every]}`,
    ],
    [
      'subscriptions',
      'Subscriptions',
      going.filter((i) => i.kind === 'subscription' && i.every !== 'year'),
      (i) =>
        [
          EVERY[i.every],
          `${whole(i.perYear)} a year`,
          i.previous && `was ${whole(i.previous.amount)} until ${monthName(i.previous.until)}`,
        ]
          .filter(Boolean)
          .join(' · '),
    ],
    [
      'bills',
      'Bills',
      going.filter((i) => i.kind === 'bill' && i.every !== 'year'),
      (i) =>
        [EVERY[i.every], i.range && `${whole(i.range[0])} to ${whole(i.range[1])}`]
          .filter(Boolean)
          .join(' · '),
    ],
    [
      'yearly',
      'Yearly',
      going.filter((i) => i.every === 'year'),
      (i) => `Yearly · next ${formatDay(i.next)}`,
    ],
    [
      'stopped',
      'Stopped',
      items.filter((i) => i.stopped),
      (i) => `Last charged ${formatDay(i.last)}`,
    ],
  ];
  const yearTotal = (list: readonly Recurring[]) =>
    whole(minor(list.reduce((sum, i) => sum + i.perYear, 0)));

  const details = (item: Recurring) => {
    const ids = new Set(item.transactionIds);
    const charges = sortTransactions(
      transactions.filter((t) => ids.has(t.id)),
      'newest',
    );
    const thisYear = charges
      .filter((t) => t.date.startsWith(today.slice(0, 4)))
      .reduce((sum, t) => sum - t.amount, 0);
    const latest = charges[0];
    const category =
      !latest || latest.subcategoryId === null
        ? 'Uncategorized'
        : (subcategoryName.get(latest.subcategoryId) ?? 'Uncategorized');
    return (
      <div role="region" aria-label={`${item.merchant} details`}>
        <div className="card">
          <dl className="group">
            <div className="value-row">
              <dt>Every</dt>
              <dd>{when(item)}</dd>
            </div>
            <div className="value-row">
              <dt>Since</dt>
              <dd>{formatShortMonth(item.first.slice(0, 7))}</dd>
            </div>
            <div className="value-row">
              <dt>This year</dt>
              <dd>{whole(minor(thisYear))}</dd>
            </div>
            <div className="value-row">
              <dt>Category</dt>
              <dd>{category}</dd>
            </div>
          </dl>
          <button
            type="button"
            className="link-button"
            onClick={() => {
              void answer(item, false);
            }}
          >
            Not recurring
          </button>
        </div>
        <TransactionList
          db={db}
          household={household}
          tree={tree}
          rules={rules}
          transactions={charges}
          accountName={accountName}
          subcategoryName={subcategoryName}
          onEdited={onEdited}
        />
      </div>
    );
  };

  const row = (item: Recurring, meta: string, onOpen?: () => void, pressed?: boolean) => {
    const inner = (
      <>
        <span className="tx-main">
          <span className="tx-merchant">{item.merchant}</span>
          <span className="tx-amount">{money(item.amount, item.steady)}</span>
        </span>
        <span className="tx-meta muted small">{meta}</span>
      </>
    );
    return onOpen ? (
      <button type="button" className="tx-row" aria-pressed={pressed} onClick={onOpen}>
        {inner}
      </button>
    ) : (
      <div className="tx-row">{inner}</div>
    );
  };

  if (items.length === 0 && ask.length === 0) {
    return <p className="muted">Nothing recurring yet.</p>;
  }

  return (
    <>
      {ask.length > 0 && (
        <div className="card" role="region" aria-label="Look recurring">
          <p>
            <strong>
              {String(ask.length)} {items.length > 0 ? 'more ' : ''}
              {ask.length === 1 ? 'looks' : 'look'} recurring
            </strong>
          </p>
          {ask.map((item) => (
            <div key={item.key} role="group" aria-label={item.merchant}>
              {row(
                item,
                `${EVERY[item.every]} · ${String(item.transactionIds.length)} charges since ${monthName(item.first.slice(0, 7))}`,
              )}
              <button
                type="button"
                onClick={() => {
                  void answer(item, true);
                }}
              >
                Recurring
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  void answer(item, false);
                }}
              >
                Not recurring
              </button>
            </div>
          ))}
        </div>
      )}
      {groups.map(([group, title, list, meta]) =>
        list.length === 0 ? null : (
          <div key={group}>
            <h2 className="section-title">
              {group === 'subscriptions' ? `${title} · ${yearTotal(list)} a year` : title}
            </h2>
            <ul className="plain-list transactions" aria-label={title}>
              {list.map((item) => {
                const id = `${group}:${item.key}`;
                return (
                  <li key={item.key}>
                    {row(
                      item,
                      meta(item),
                      () => {
                        setOpen(open === id ? null : id);
                      },
                      open === id,
                    )}
                    {open === id && details(item)}
                  </li>
                );
              })}
            </ul>
          </div>
        ),
      )}
    </>
  );
}
