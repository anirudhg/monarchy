import { merchantKey } from './merchantKey';
import type { Id, IsoDate, Transaction } from './model';
import { abs, minor, type Minor } from './money';

/** What finding recurring charges needs of a transaction. */
export type Charge = Pick<
  Transaction,
  'id' | 'merchant' | 'date' | 'amount' | 'subcategoryId' | 'accountId'
>;

export type Every = 'week' | 'twoWeeks' | 'month' | 'year';

/** Charges on a schedule from one merchant, at one amount if it bills several (decision 0021). */
export interface Recurring {
  /**
   * As answers are kept: the merchant key, or "<merchant key>#<cents>" for one of several
   * amounts at the same merchant.
   */
  key: string;
  /** The merchant's name on its latest charge. */
  merchant: string;
  every: Every;
  /** Positive. The latest charge if steady; the average over the last 12 months if not. */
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
  /** Three or more charges whose amounts don't swing a lot: listed without asking. */
  clear: boolean;
  /** The latest charge's sub-category, which files it under a category. */
  subcategoryId: Id | null;
  /** Accounts it's charged to, the latest charge's first. */
  accountIds: Id[];
  transactionIds: Id[];
}

const DAY = 86_400_000;

interface Schedule {
  every: Every;
  /** Days between charges that fit, a few days either way. */
  min: number;
  max: number;
  /** Days past due that count as stopped. */
  late: number;
  perYear: number;
}

const SCHEDULES: readonly Schedule[] = [
  { every: 'week', min: 5, max: 9, late: 7, perYear: 52 },
  { every: 'twoWeeks', min: 12, max: 16, late: 10, perYear: 26 },
  { every: 'month', min: 24, max: 38, late: 10, perYear: 12 },
  { every: 'year', min: 350, max: 380, late: 30, perYear: 1 },
];

/** A changed price counts within 1%; amounts that swing to more than double are asked about. */
const SAME = 0.01;
const SWING = 2;
/** For one you said is recurring: how loosely its gaps may fit. */
const LOOSE = 0.3;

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

/** Days between charges, oldest first. */
function gapsOf(charges: readonly Charge[]): number[] {
  return charges
    .slice(1)
    .map((c, i) => Math.round((time(c.date) - time(charges[i]?.date ?? c.date)) / DAY));
}

/**
 * The schedule these charges (oldest first) keep: every gap fits it, or is two or three of it
 * where a charge was missed, and misses are occasional (one in four gaps at most).
 */
function scheduleOf(charges: readonly Charge[]): Schedule | undefined {
  const gaps = gapsOf(charges);
  if (gaps.length === 0) return undefined;
  return SCHEDULES.find((s) => {
    let misses = 0;
    for (const g of gaps) {
      if (g >= s.min && g <= s.max) continue;
      const missed = s.every !== 'year' && [2, 3].some((k) => g >= k * s.min && g <= k * s.max);
      if (!missed) return false;
      misses += 1;
    }
    return misses <= Math.floor((gaps.length + 1) / 4);
  });
}

/** For one you said is recurring: the schedule most of its gaps loosely fit. */
function looseScheduleOf(charges: readonly Charge[]): Schedule | undefined {
  const gaps = gapsOf(charges);
  let best: { schedule: Schedule; fit: number } | undefined;
  for (const s of SCHEDULES) {
    const fit = gaps.filter((g) => g >= s.min * (1 - LOOSE) && g <= s.max * (1 + LOOSE)).length;
    if (fit * 2 >= gaps.length && fit > 0 && (!best || fit > best.fit)) best = { schedule: s, fit };
  }
  return best?.schedule;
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
  schedule: Schedule,
  asOf: IsoDate,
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
  const next = nextDate(latest.date, schedule.every);
  const perYear = amount * schedule.perYear;
  const swingsALot = !steady && Math.max(...amounts) > Math.min(...amounts) * SWING;
  return {
    key,
    merchant: latest.merchant,
    every: schedule.every,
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
    clear: charges.length >= 3 && !swingsALot,
    subcategoryId: latest.subcategoryId,
    accountIds: [...new Set(charges.map((c) => c.accountId).reverse())],
    transactionIds: charges.map((c) => c.id),
  };
}

interface Options {
  today: IsoDate;
  /** What you said, by key (see Recurring.key): true is recurring, false is not. */
  answers: ReadonlyMap<string, boolean>;
}

/** Money out, by merchant key, oldest first. */
function byMerchant(transactions: readonly Charge[]): Map<string, Charge[]> {
  const groups = new Map<string, Charge[]>();
  for (const t of [...transactions].sort((a, b) => a.date.localeCompare(b.date))) {
    if (t.amount >= 0) continue;
    const key = merchantKey(t.merchant);
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }
  return groups;
}

/** Each amount at a merchant, with its charges, in the order first charged. */
function byAmount(charges: readonly Charge[]): Map<number, Charge[]> {
  const groups = new Map<number, Charge[]>();
  for (const c of charges) groups.set(cents(c), [...(groups.get(cents(c)) ?? []), c]);
  return groups;
}

/**
 * Merchants that charge on a schedule: weekly, every two weeks, monthly or yearly, a few days
 * either way, allowing an occasional missed charge. Where a merchant's charges don't keep one
 * schedule (it bills several subscriptions, or has other purchases too), each amount charged
 * three or more times is tried on its own. One you said is recurring is listed on a looser
 * fit. `items` are listed: clear ones and those you said are recurring. `ask` are the rest,
 * not stopped and not yet answered. Both are largest per year first. "Stopped" goes by the
 * latest transaction imported, so statements not imported yet don't stop anything.
 */
export function findRecurring(
  transactions: readonly Charge[],
  { today, answers }: Options,
): { items: Recurring[]; ask: Recurring[] } {
  const latest = transactions.reduce((max, t) => (t.date > max ? t.date : max), '');
  const asOf = latest < today ? latest : today;

  const found: Recurring[] = [];
  for (const [key, charges] of byMerchant(transactions)) {
    if (answers.get(key) === false || charges.length < 2) continue;
    const schedule = scheduleOf(charges);
    if (schedule) {
      found.push(describe(key, charges, schedule, asOf));
      continue;
    }
    let parts = 0;
    for (const [amount, atAmount] of byAmount(charges)) {
      const partKey = `${key}#${String(amount)}`;
      const fits = atAmount.length >= 3 ? scheduleOf(atAmount) : undefined;
      if (!fits || answers.get(partKey) === false) continue;
      found.push(describe(partKey, atAmount, fits, asOf));
      parts += 1;
    }
    const loose = parts === 0 && answers.get(key) === true ? looseScheduleOf(charges) : undefined;
    if (loose) found.push(describe(key, charges, loose, asOf));
  }

  found.sort((a, b) => b.perYear - a.perYear);
  return {
    items: found.filter((r) => r.clear || answers.get(r.key) === true),
    ask: found.filter((r) => !r.clear && !answers.has(r.key) && !r.stopped),
  };
}

/** Why a merchant is or isn't in Recurring. */
export type Why =
  | { reason: 'listed' }
  | { reason: 'asked' }
  | { reason: 'notRecurring' }
  | { reason: 'tooFew'; count: number }
  /** Days between charges, oldest first. */
  | { reason: 'uneven'; gaps: number[] }
  /** Each amount and how many times it was charged, most first. */
  | { reason: 'amounts'; counts: [Minor, number][] };

/**
 * For checking on the phone why a merchant isn't listed, without sharing its charges: the
 * reason, its charges (newest first), and whether "Make recurring" would find a schedule.
 */
export function explainRecurring(
  transactions: readonly Charge[],
  merchant: string,
  options: Options,
): { why: Why; charges: Charge[]; canMake: boolean } {
  const key = merchantKey(merchant);
  const charges = byMerchant(transactions).get(key) ?? [];
  const newestFirst = [...charges].reverse();
  const canMake = charges.length >= 2 && looseScheduleOf(charges) !== undefined;
  const result = (why: Why) => ({ why, charges: newestFirst, canMake });

  if (options.answers.get(key) === false) return result({ reason: 'notRecurring' });
  const { items, ask } = findRecurring(charges, options);
  if (items.length > 0) return result({ reason: 'listed' });
  if (ask.length > 0) return result({ reason: 'asked' });
  if (charges.length < 2) return result({ reason: 'tooFew', count: charges.length });
  const amounts = byAmount(charges);
  if (priceChange(charges.map(cents)) === 'varies' && amounts.size > 1) {
    const counts = [...amounts]
      .map(([amount, list]): [Minor, number] => [minor(amount), list.length])
      .sort((a, b) => b[1] - a[1]);
    return result({ reason: 'amounts', counts });
  }
  return result({ reason: 'uneven', gaps: gapsOf(charges) });
}

/**
 * Each charge due from `from` to `to` (inclusive), oldest first: a weekly one once a week,
 * a late one from its next date after `from`. Stopped ones aren't due.
 */
export function dueBetween(
  items: readonly Recurring[],
  from: IsoDate,
  to: IsoDate,
): { date: IsoDate; item: Recurring }[] {
  const due: { date: IsoDate; item: Recurring }[] = [];
  for (const item of items) {
    if (item.stopped) continue;
    for (let date = item.next; date <= to; date = nextDate(date, item.every))
      if (date >= from) due.push({ date, item });
  }
  return due.sort((a, b) => a.date.localeCompare(b.date) || b.item.perYear - a.item.perYear);
}
