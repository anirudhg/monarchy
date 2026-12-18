import { useState } from 'react';
import type { CategoryTree } from '../domain/categories';
import type { Household, Id, IsoDate, Rule, Transaction } from '../domain/model';
import { merchantKey } from '../domain/merchantKey';
import { abs, formatMoney, minor, type Minor } from '../domain/money';
import {
  billSubcategories,
  dueBetween,
  explainRecurring,
  type Every,
  type Recurring,
  type RecurringPart,
  type Why,
} from '../domain/recurring';
import type { RecurringEvery } from '../domain/savedReports';
import { sortTransactions } from '../domain/transactionFilter';
import { saveRecurringAnswer, saveRecurringName } from '../storage/recurring';
import type { MonarchyDb } from '../storage/schema';
import { formatDate, formatDay, formatMonthName, formatShortMonth, formatWeekday } from './format';
import { Sheet } from './Sheet';
import { TransactionList } from './TransactionList';

/** The filter under Next 30 days. Other: weekly and every two weeks. */

const EVERY_FILTER: readonly (readonly [RecurringEvery, string])[] = [
  ['all', 'All'],
  ['month', 'Monthly'],
  ['year', 'Yearly'],
  ['other', 'Other'],
];

const EVERY: Record<Every, string> = {
  week: 'Weekly',
  twoWeeks: 'Every 2 weeks',
  month: 'Monthly',
  year: 'Yearly',
};

const matches = (every: RecurringEvery, item: Recurring) =>
  every === 'all' ||
  (every === 'other' ? item.every === 'week' || item.every === 'twoWeeks' : item.every === every);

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

/** "19, 74 and 7". */
const listed = (parts: readonly string[]) =>
  parts.length <= 1
    ? (parts[0] ?? '')
    : `${parts.slice(0, -1).join(', ')} and ${String(parts.at(-1))}`;

const charges = (count: number) => (count === 1 ? '1 charge' : `${String(count)} charges`);

const PART_STATUS: Record<RecurringPart['status'], string> = {
  listed: 'In Recurring',
  asked: 'Waiting for you',
  stopped: 'Stopped',
  notRecurring: 'Not recurring',
  notFound: 'Not found',
};

const times = (count: number) =>
  count === 1 ? 'once' : count === 2 ? 'twice' : `${String(count)} times`;

/**
 * Recurring (decision 0021): what charges on a schedule, found in your transactions. New ones
 * that aren't clear are asked about once, in a card at the top. Then what's due in the next
 * 30 days, as an agenda; then, filtered by how often, each category's recurring charges and
 * ones that stopped, each section collapsible with its count and yearly total. Tapping a row
 * shows its details and charges right under it, as the other reports do. "Missing one?"
 * checks on the phone why a merchant isn't listed.
 */
export function RecurringReport({
  db,
  household,
  tree,
  rules,
  transactions,
  items,
  ask,
  answers,
  names,
  today,
  accountName,
  subcategoryName,
  every,
  open,
  onChange,
  onEdited,
}: {
  db: MonarchyDb;
  household: Household;
  tree: readonly CategoryTree[];
  rules: readonly Rule[];
  transactions: readonly Transaction[];
  items: readonly Recurring[];
  ask: readonly Recurring[];
  answers: ReadonlyMap<string, boolean>;
  /** Names you gave to one of several amounts at a merchant. */
  names: ReadonlyMap<string, string>;
  today: IsoDate;
  accountName: ReadonlyMap<Id, string>;
  subcategoryName: ReadonlyMap<Id, string>;
  every: RecurringEvery;
  open: readonly string[];
  onChange: (next: { recurringEvery?: RecurringEvery; recurringOpen?: string[] }) => void;
  onEdited: () => void;
}) {
  // The row showing its details, as "<section>:<key>": a charge can be in two sections.
  const [shown, setShown] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const money = (amount: Minor, steady = true) =>
    steady
      ? formatMoney(amount, household.currency)
      : `about ${formatMoney(amount, household.currency, { whole: true })}`;
  const whole = (amount: Minor) => formatMoney(amount, household.currency, { whole: true });
  const monthName = (month: string) =>
    month.slice(0, 4) === today.slice(0, 4) ? formatMonthName(month) : formatShortMonth(month);
  const account = (item: Recurring) =>
    accountName.get(item.accountIds[0] ?? '') ?? 'Unknown account';
  const title = (item: Recurring) => {
    const name = names.get(item.key);
    return name ? `${item.merchant} · ${name}` : item.merchant;
  };
  const yearly = (list: readonly Recurring[]) =>
    whole(minor(list.reduce((sum, i) => sum + i.perYear, 0)));
  const answer = async (key: string, recurring: boolean) => {
    await saveRecurringAnswer(db, household.id, key, recurring);
    setShown(null);
    onEdited();
  };
  const toggleOpen = (section: string) => {
    onChange({
      recurringOpen: open.includes(section)
        ? open.filter((s) => s !== section)
        : [...open, section],
    });
  };

  const categoryOf = new Map(
    tree.flatMap(({ category, subcategories }) =>
      subcategories.map((s) => [s.id, category.id] as const),
    ),
  );
  const inAMonth = new Date(Date.parse(`${today}T00:00:00Z`) + 30 * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const next = dueBetween(items, today, inAMonth);
  const filtered = items.filter((i) => matches(every, i));
  // Each category's, in the categories' order, then uncategorized; then what stopped.
  const sections: { id: string; name: string; list: Recurring[] }[] = [
    ...tree.map(({ category }) => ({
      id: category.id,
      name: category.name,
      list: filtered.filter(
        (i) =>
          !i.stopped && i.subcategoryId !== null && categoryOf.get(i.subcategoryId) === category.id,
      ),
    })),
    {
      id: 'uncategorized',
      name: 'Uncategorized',
      list: filtered.filter(
        (i) => !i.stopped && (i.subcategoryId === null || !categoryOf.has(i.subcategoryId)),
      ),
    },
    { id: 'stopped', name: 'Stopped', list: filtered.filter((i) => i.stopped) },
  ].filter((section) => section.list.length > 0);

  /** Always how often, account, then yearly cost (or when it stopped). */
  const meta = (item: Recurring) =>
    [
      EVERY[item.every],
      account(item),
      item.stopped ? `Last charged ${formatDay(item.last)}` : `${whole(item.perYear)} a year`,
    ].join(' · ');

  /** Its name, marked when a card pays it back. */
  const nameOf = (item: Recurring) => {
    const back = item.back >= item.amount ? 'reimbursed' : item.back > 0 ? 'part reimbursed' : null;
    return (
      <span className="tx-merchant">
        {title(item)}
        {back && <span className="tag">{back}</span>}
      </span>
    );
  };

  const details = (item: Recurring) => {
    const ids = new Set([...item.transactionIds, ...item.creditIds]);
    const charges = sortTransactions(
      transactions.filter((t) => ids.has(t.id)),
      'newest',
    );
    // Net of credits that paid it back.
    const thisYear = charges
      .filter((t) => t.date.startsWith(today.slice(0, 4)))
      .reduce((sum, t) => sum - t.amount, 0);
    const category =
      item.subcategoryId === null
        ? 'Uncategorized'
        : (subcategoryName.get(item.subcategoryId) ?? 'Uncategorized');
    return (
      <div role="region" aria-label={`${item.merchant} details`}>
        <div className="card">
          <dl className="group">
            <div className="value-row">
              <dt>Every</dt>
              <dd>{when(item)}</dd>
            </div>
            {!item.stopped && (
              <div className="value-row">
                <dt>Next</dt>
                <dd>{formatDate(item.next)}</dd>
              </div>
            )}
            <div className="value-row">
              <dt>Since</dt>
              <dd>{formatShortMonth(item.first.slice(0, 7))}</dd>
            </div>
            {item.previous && (
              <div className="value-row">
                <dt>Price</dt>
                <dd>
                  was {whole(item.previous.amount)} until {formatShortMonth(item.previous.until)}
                </dd>
              </div>
            )}
            {item.range && (
              <div className="value-row">
                <dt>Range</dt>
                <dd>
                  {whole(item.range[0])} to {whole(item.range[1])}
                </dd>
              </div>
            )}
            <div className="value-row">
              <dt>This year</dt>
              <dd>{whole(minor(thisYear))}</dd>
            </div>
            {item.back > 0 && (
              <div className="value-row">
                <dt>Paid back</dt>
                <dd>{money(item.back)}</dd>
              </div>
            )}
            <div className="value-row">
              <dt>Category</dt>
              <dd>{category}</dd>
            </div>
            <div className="value-row">
              <dt>{item.accountIds.length > 1 ? 'Accounts' : 'Account'}</dt>
              <dd>
                {item.accountIds.map((id) => accountName.get(id) ?? 'Unknown account').join(', ')}
              </dd>
            </div>
          </dl>
          {item.key.includes('#') && (
            <label className="field">
              <span className="muted small">Name</span>
              <input
                defaultValue={names.get(item.key) ?? ''}
                autoComplete="off"
                enterKeyHint="done"
                onKeyDown={(event) => {
                  if (event.key === 'Enter') event.currentTarget.blur();
                }}
                onBlur={(event) => {
                  const name = event.currentTarget.value.trim();
                  if (name === (names.get(item.key) ?? '')) return;
                  void saveRecurringName(db, household.id, item.key, name).then(onEdited);
                }}
              />
            </label>
          )}
          <button
            type="button"
            className="link-button"
            onClick={() => {
              void answer(item.key, false);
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

  const toggleShown = (id: string) => {
    setShown(shown === id ? null : id);
  };

  /** A section's heading: tap to open or close it; its count and total on the right. */
  const heading = (id: string, name: string, count: number, total: string) => (
    <div className="recurring-heading">
      <button
        type="button"
        aria-expanded={open.includes(id)}
        onClick={() => {
          toggleOpen(id);
        }}
      >
        {name}
      </button>
      <span className="muted">
        {String(count)} · {total}
      </span>
    </div>
  );

  const missing = (
    <div className="group">
      <button
        type="button"
        className="nav-row"
        onClick={() => {
          setChecking(true);
        }}
      >
        Missing one?
      </button>
    </div>
  );
  const sheet = checking && (
    <MissingSheet
      transactions={transactions}
      bills={billSubcategories(tree)}
      answers={answers}
      names={names}
      today={today}
      currency={household.currency}
      accountName={accountName}
      onMake={async (key) => {
        await saveRecurringAnswer(db, household.id, key, true);
        setChecking(false);
        onEdited();
      }}
      onClose={() => {
        setChecking(false);
      }}
    />
  );

  if (items.length === 0 && ask.length === 0) {
    return (
      <>
        <p className="muted">Nothing recurring yet.</p>
        {missing}
        {sheet}
      </>
    );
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
              <div className="tx-row">
                <span className="tx-main">
                  <span className="tx-merchant">{title(item)}</span>
                  <span className="tx-amount">{money(item.amount, item.steady)}</span>
                </span>
                <span className="tx-meta muted small">
                  {EVERY[item.every]} · {account(item)} · {String(item.transactionIds.length)}{' '}
                  charges since {monthName(item.first.slice(0, 7))}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  void answer(item.key, true);
                }}
              >
                Recurring
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  void answer(item.key, false);
                }}
              >
                Not recurring
              </button>
            </div>
          ))}
        </div>
      )}

      {next.length > 0 && (
        <section className="card agenda" aria-label="Next 30 days">
          {heading(
            'next',
            'Next 30 days',
            next.length,
            whole(minor(next.reduce((sum, d) => sum + d.item.amount, 0))),
          )}
          {open.includes('next') && (
            <ul className="plain-list agenda-list">
              {next.map(({ date, item }) => {
                const id = `next:${item.key}@${date}`;
                return (
                  <li key={id}>
                    <button
                      type="button"
                      className="agenda-row"
                      aria-pressed={shown === id}
                      onClick={() => {
                        toggleShown(id);
                      }}
                    >
                      <span className="agenda-date" aria-label={formatDate(date)}>
                        <strong>{Number(date.slice(8, 10))}</strong>
                        <span className="small">{formatMonthName(date.slice(0, 7))}</span>
                      </span>
                      <span className="agenda-main">
                        <span className="tx-main">
                          {nameOf(item)}
                          <span className="tx-amount">{money(item.amount, item.steady)}</span>
                        </span>
                        <span className="tx-meta muted small">
                          {EVERY[item.every]} · {account(item)}
                        </span>
                      </span>
                    </button>
                    {shown === id && details(item)}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      <div className="segmented" role="group" aria-label="How often">
        {EVERY_FILTER.map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={every === value}
            onClick={() => {
              onChange({ recurringEvery: value });
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {sections.map(({ id, name, list }) => (
        <section key={id} className="recurring-section" aria-label={name}>
          {heading(id, name, list.length, `${yearly(list)} a year`)}
          {open.includes(id) && (
            <ul className="plain-list transactions">
              {list.map((item) => {
                const rowId = `${id}:${item.key}`;
                return (
                  <li key={item.key}>
                    <button
                      type="button"
                      className="tx-row"
                      aria-pressed={shown === rowId}
                      onClick={() => {
                        toggleShown(rowId);
                      }}
                    >
                      <span className="tx-main">
                        {nameOf(item)}
                        <span className="tx-amount">{money(item.amount, item.steady)}</span>
                      </span>
                      <span className="tx-meta muted small">{meta(item)}</span>
                    </button>
                    {shown === rowId && details(item)}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ))}

      {missing}
      {sheet}
    </>
  );
}

/** Says, on the phone, why a merchant isn't in Recurring, and lets you add it. */
function MissingSheet({
  transactions,
  bills,
  answers,
  names,
  today,
  currency,
  accountName,
  onMake,
  onClose,
}: {
  transactions: readonly Transaction[];
  bills: ReadonlySet<Id>;
  answers: ReadonlyMap<string, boolean>;
  names: ReadonlyMap<string, string>;
  today: IsoDate;
  currency: Household['currency'];
  accountName: ReadonlyMap<Id, string>;
  /** Says a merchant, or one of its amounts, is recurring. */
  onMake: (key: string) => Promise<void>;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [merchant, setMerchant] = useState<string | null>(null);
  const money = (amount: Minor) => formatMoney(amount, currency);

  // Merchants with money out, most charges first.
  const counts = new Map<string, number>();
  for (const t of transactions)
    if (t.amount < 0) counts.set(t.merchant, (counts.get(t.merchant) ?? 0) + 1);
  const needle = query.trim().toLowerCase();
  const merchants = [...counts]
    .filter(([name]) => needle === '' || name.toLowerCase().includes(needle))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8);

  const reason = (why: Why): string => {
    switch (why.reason) {
      case 'listed':
        return 'It’s in Recurring.';
      case 'asked':
        return 'It’s at the top of Recurring, waiting for your answer.';
      case 'stopped':
        return `It stopped: last charged ${formatDay(why.last)}.`;
      case 'notRecurring':
        return 'You said it’s not recurring.';
      case 'tooFew':
        return why.count === 1 ? 'Only 1 charge.' : 'Only 2 charges.';
      case 'uneven':
        return `Charges aren’t evenly spaced: ${listed(why.gaps.slice(-8).map(String))} days apart.`;
      case 'amounts':
        return `Several amounts: ${listed(why.counts.slice(0, 5).map(([amount, count]) => `${money(amount)} ${times(count)}`))}.`;
      case 'parts':
        return 'Several amounts, each checked on its own.';
    }
  };

  const checked =
    merchant === null ? null : explainRecurring(transactions, merchant, { today, answers, bills });
  const canAdd =
    checked !== null &&
    checked.canMake &&
    (checked.why.reason === 'notRecurring' ||
      checked.why.reason === 'uneven' ||
      checked.why.reason === 'amounts' ||
      checked.why.reason === 'tooFew');

  return (
    <Sheet title="Missing one?" onClose={onClose}>
      {merchant === null || checked === null ? (
        <>
          <label className="field">
            <span className="muted small">Merchant</span>
            <input
              type="search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
              }}
            />
          </label>
          <ul className="plain-list" aria-label="Merchants">
            {merchants.map(([name, count]) => (
              <li key={name}>
                <button
                  type="button"
                  className="row-button"
                  onClick={() => {
                    setMerchant(name);
                  }}
                >
                  {name} <span className="muted small">{String(count)}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <div role="region" aria-label={merchant}>
          <p>
            <strong>{merchant}</strong>
          </p>
          <p>{reason(checked.why)}</p>
          {checked.why.reason === 'parts' && (
            <ul className="plain-list transactions" aria-label="Amounts">
              {checked.why.parts.map((part) => (
                <li key={part.key}>
                  <div className="tx-row">
                    <span className="tx-main">
                      <span className="tx-merchant">
                        {[money(part.amount), names.get(part.key)].filter(Boolean).join(' · ')}
                      </span>
                      <span className="tx-amount">{PART_STATUS[part.status]}</span>
                    </span>
                    <span className="tx-meta muted small">
                      {[part.every && EVERY[part.every], charges(part.count)]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </div>
                  {part.canMake && (
                    <button
                      type="button"
                      onClick={() => {
                        void onMake(part.key);
                      }}
                    >
                      Make recurring
                    </button>
                  )}
                </li>
              ))}
              {checked.why.others > 0 && (
                <li>
                  <div className="tx-row">
                    <span className="tx-main">
                      <span className="tx-merchant">Other amounts</span>
                    </span>
                    <span className="tx-meta muted small">{charges(checked.why.others)}</span>
                  </div>
                </li>
              )}
            </ul>
          )}
          {canAdd && (
            <button
              type="button"
              onClick={() => {
                void onMake(merchantKey(merchant));
              }}
            >
              Make recurring
            </button>
          )}
          <button
            type="button"
            className="secondary"
            onClick={() => {
              setMerchant(null);
            }}
          >
            Another merchant
          </button>
          <ul className="plain-list transactions" aria-label="Charges">
            {checked.charges.slice(0, 24).map((c) => (
              <li key={c.id}>
                <div className="tx-row">
                  <span className="tx-main">
                    <span className="tx-merchant">{formatDate(c.date)}</span>
                    <span className="tx-amount">{money(abs(c.amount))}</span>
                  </span>
                  <span className="tx-meta muted small">
                    {accountName.get(c.accountId) ?? 'Unknown account'}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Sheet>
  );
}
