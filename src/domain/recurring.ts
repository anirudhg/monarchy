import { merchantKey } from './merchantKey';
import type { CategoryTree } from './categories';
import type { Id, IsoDate, Transaction } from './model';
import { abs, minor, type Minor } from './money';

/** What finding recurring charges needs of a transaction. */
export type Charge = Pick<Transaction, 'id' | 'merchant' | 'date' | 'amount' | 'subcategoryId'>;

export type Every = 'week' | 'twoWeeks' | 'month' | 'year';

/** A merchant that charges on a schedule (decision 0021). Amounts are positive. */
export interface Recurring {
  /** The merchant, as answers are kept. */
  key: string;
  /** The merchant's name on its latest charge. */
  merchant: string;
  every: Every;
  /** A bill varies or is for housing, utilities or insurance; anything else is a subscription. */
  kind: 'subscription' | 'bill';
  /** The latest charge if steady; the average over the last 12 months if not. */
  amount: Minor;
  /** Every charge the same, apart from one price change. */
  steady: boolean;
  /** Smallest and largest charge, for one that isn't steady. */
  range: [Minor, Minor] | null;
  /** The price before a change, and the last month it was charged. */
  previous: { amount: Minor; until: string } | null;
  first: IsoDate;
  last: IsoDate;
  next: IsoDate;
  /** Its charge is well past due, going by what's been imported. */
  stopped: boolean;
  perMonth: Minor;
  perYear: Minor;
  /** Three or more charges, steady or a bill: listed without asking. */
  clear: boolean;
  transactionIds: Id[];
  subcategoryIds: (Id | null)[];
}

const DAY = 86_400_000;

/** Gaps between charges, in days, that make each schedule; and how late counts as stopped. */
const SCHEDULES: readonly {
  every: Every;
  min: number;
  max: number;
  late: number;
  perYear: number;
}[] = [
  { every: 'week', min: 6, max: 8, late: 7, perYear: 52 },
  { every: 'twoWeeks', min: 13, max: 15, late: 10, perYear: 26 },
  { every: 'month', min: 27, max: 35, late: 10, perYear: 12 },
  { every: 'year', min: 355, max: 375, late: 30, perYear: 1 },
];

/** A changed price counts within 1%; a bill that isn't steady swings up to double. */
const SAME = 0.01;
const SWING = 2;

const time = (date: IsoDate) => Date.parse(`${date}T00:00:00Z`);
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const cents = (c: Charge): number => abs(c.amount);
const same = (a: number, b: number) => Math.abs(a - b) <= Math.max(a, b) * SAME;

function nextDate(last: IsoDate, every: Every): IsoDate {
  if (every === 'week') return iso(time(last) + 7 * DAY);
  if (every === 'twoWeeks') return iso(time(last) + 14 * DAY);
  const [y, m, d] = last.split('-').map(Number) as [number, number, number];
  const months = every === 'month' ? 1 : 12;
  const end = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  return iso(Date.UTC(y, m - 1 + months, Math.min(d, end)));
}

/** The schedule every gap between these charges (oldest first) fits, if any. */
function scheduleOf(charges: readonly Charge[]) {
  const gaps = charges
    .slice(1)
    .map((c, i) => (time(c.date) - time(charges[i]?.date ?? c.date)) / DAY);
  return SCHEDULES.find((s) => gaps.length > 0 && gaps.every((g) => g >= s.min && g <= s.max));
}

/** Where one price changed to another for good, if the amounts are otherwise the same. */
function priceChange(amounts: readonly number[]): { at: number } | null | 'varies' {
  let at: number | null = null;
  for (let i = 1; i < amounts.length; i += 1) {
    if (same(amounts[i] ?? 0, amounts[i - 1] ?? 0)) continue;
    if (at !== null) return 'varies';
    at = i;
  }
  return at === null ? null : { at };
}

function describe(
  key: string,
  charges: readonly Charge[],
  schedule: (typeof SCHEDULES)[number],
  { asOf, bills }: { asOf: IsoDate; bills: ReadonlySet<Id> },
): Recurring {
  const amounts = charges.map(cents);
  const change = priceChange(amounts);
  const steady = change !== 'varies';
  const latest = charges.at(-1) ?? charges[0];
  if (!latest) throw new Error('No charges');
  const yearAgo = iso(time(latest.date) - 365 * DAY);
  const recent = amounts.filter((_, i) => (charges[i]?.date ?? '') > yearAgo);
  const amount = steady
    ? cents(latest)
    : Math.round(recent.reduce((s, a) => s + a, 0) / recent.length);
  const before = change !== null && change !== 'varies' ? charges[change.at - 1] : undefined;
  const billByCategory = charges.some(
    (c) => c.subcategoryId !== null && bills.has(c.subcategoryId),
  );
  const next = nextDate(latest.date, schedule.every);
  const perYear = amount * schedule.perYear;
  const swingsALot = !steady && Math.max(...amounts) > Math.min(...amounts) * SWING;
  return {
    key,
    merchant: latest.merchant,
    every: schedule.every,
    kind: !steady || billByCategory ? 'bill' : 'subscription',
    amount: minor(amount),
    steady,
    range: steady ? null : [minor(Math.min(...amounts)), minor(Math.max(...amounts))],
    previous: before ? { amount: minor(cents(before)), until: before.date.slice(0, 7) } : null,
    first: charges[0]?.date ?? latest.date,
    last: latest.date,
    next,
    stopped: time(next) + schedule.late * DAY < time(asOf),
    perMonth: minor(Math.round(perYear / 12)),
    perYear: minor(perYear),
    clear: charges.length >= 3 && (!swingsALot || billByCategory),
    transactionIds: charges.map((c) => c.id),
    subcategoryIds: [...new Set(charges.map((c) => c.subcategoryId))],
  };
}

/**
 * Merchants that charge on a schedule: weekly, every two weeks, monthly or yearly, a few days
 * either way. Where a merchant also has other charges, the ones at its most common amount are
 * tried. `answers` is what you said, by merchant key: true is recurring, false is not.
 * `items` are listed: clear ones and those you said are recurring. `ask` are the rest, not
 * stopped and not yet answered. Both are largest per year first. "Stopped" goes by the latest
 * transaction imported, so statements not imported yet don't stop anything.
 */
export function findRecurring(
  transactions: readonly Charge[],
  {
    today,
    answers,
    bills,
  }: { today: IsoDate; answers: ReadonlyMap<string, boolean>; bills: ReadonlySet<Id> },
): { items: Recurring[]; ask: Recurring[] } {
  const latest = transactions.reduce((max, t) => (t.date > max ? t.date : max), '');
  const asOf = latest < today ? latest : today;
  const byMerchant = new Map<string, Charge[]>();
  for (const t of transactions) {
    if (t.amount >= 0) continue;
    const key = merchantKey(t.merchant);
    byMerchant.set(key, [...(byMerchant.get(key) ?? []), t]);
  }

  const found: Recurring[] = [];
  for (const [key, all] of byMerchant) {
    if (answers.get(key) === false || all.length < 2) continue;
    const charges = [...all].sort((a, b) => a.date.localeCompare(b.date));
    let schedule = scheduleOf(charges);
    let used = charges;
    if (!schedule) {
      const counts = new Map<number, number>();
      for (const c of charges) counts.set(cents(c), (counts.get(cents(c)) ?? 0) + 1);
      const [common, count] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? [0, 0];
      used = charges.filter((c) => cents(c) === common);
      schedule = count >= 3 ? scheduleOf(used) : undefined;
    }
    if (schedule) found.push(describe(key, used, schedule, { asOf, bills }));
  }

  found.sort((a, b) => b.perYear - a.perYear);
  return {
    items: found.filter((r) => r.clear || answers.get(r.key) === true),
    ask: found.filter((r) => !r.clear && !answers.has(r.key) && !r.stopped),
  };
}

/** Sub-categories whose charges are bills: Housing, Bills & Utilities, and Insurance. */
export function billSubcategories(tree: readonly CategoryTree[]): Set<Id> {
  const ids = new Set<Id>();
  for (const { category, subcategories } of tree) {
    const wholeCategory = category.key === 'housing' || category.key === 'bills-utilities';
    for (const s of subcategories) if (wholeCategory || s.key === 'insurance') ids.add(s.id);
  }
  return ids;
}
