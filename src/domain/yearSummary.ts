import type { CategoryTree } from './categories';
import { cashFlow } from './cashFlow';
import type { IsoDate, Transaction } from './model';
import { minor, type Minor } from './money';

type Flow = Pick<Transaction, 'date' | 'amount' | 'subcategoryId'>;

/** Spending per month against the period before: within 5% reads as about the same. */
export interface Change {
  direction: 'same' | 'more' | 'less';
  percent: number;
}

export interface YearSummary {
  income: Minor;
  taxes: Minor;
  /** As cash flow counts it: expenses netted, uncategorized and transfers in, taxes out. */
  spent: Minor;
  /** Income less taxes and spending. */
  kept: Minor;
  /** Kept as a share of income; null with no income. */
  keptRate: number | null;
  /** Spent per finished month with anything in it; null with none. */
  perMonth: Minor | null;
  /** The same for the 12 months before. */
  previousPerMonth: Minor | null;
  change: Change | null;
  /** Months so far with nothing imported, as runs of [first, last], "YYYY-MM". */
  missing: [string, string][];
}

const SAME = 0.05;

const monthOf = (date: IsoDate) => date.slice(0, 7);

function addMonths(month: string, steps: number): string {
  const year = Number(month.slice(0, 4));
  const index = Number(month.slice(5, 7)) - 1 + steps;
  const y = year + Math.floor(index / 12);
  const m = ((index % 12) + 12) % 12;
  return `${String(y)}-${String(m + 1).padStart(2, '0')}`;
}

function lastDay(month: string): IsoDate {
  const [y, m] = [Number(month.slice(0, 4)), Number(month.slice(5, 7))];
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

/** The 12 months ending with the one `today` is in. */
export function last12Months(today: IsoDate): { from: IsoDate; to: IsoDate } {
  const month = monthOf(today);
  return { from: `${addMonths(month, -11)}-01`, to: lastDay(month) };
}

/** Sorted months, joined where they follow on. */
export function monthRanges(months: readonly string[]): [string, string][] {
  const runs: [string, string][] = [];
  for (const month of months) {
    const run = runs.at(-1);
    if (run && addMonths(run[1], 1) === month) run[1] = month;
    else runs.push([month, month]);
  }
  return runs;
}

/** Spent per finished month with anything in it, in `from`–`to`. */
function perMonth(
  transactions: readonly Flow[],
  tree: readonly CategoryTree[],
  from: IsoDate,
  to: IsoDate,
  today: IsoDate,
): Minor | null {
  const byMonth = new Map<string, Flow[]>();
  for (const t of transactions) {
    if (t.date < from || t.date > to || monthOf(t.date) >= monthOf(today)) continue;
    const list = byMonth.get(monthOf(t.date)) ?? [];
    list.push(t);
    byMonth.set(monthOf(t.date), list);
  }
  if (byMonth.size === 0) return null;
  const total = [...byMonth.values()].reduce((sum, list) => sum + cashFlow(list, tree).spent, 0);
  return minor(Math.round(total / byMonth.size));
}

/**
 * Your year at a glance (decision 0019): what came in, went out and was kept over `from`–`to`
 * (a calendar year or the last 12 months), spending per month, how that compares with the 12
 * months before, and which months so far have nothing imported.
 */
export function yearSummary(
  transactions: readonly Flow[],
  tree: readonly CategoryTree[],
  { from, to, today }: { from: IsoDate; to: IsoDate; today: IsoDate },
): YearSummary {
  const inPeriod = transactions.filter((t) => t.date >= from && t.date <= to);
  const flow = cashFlow(inPeriod, tree);
  const kept = flow.income - flow.taxes - flow.spent;

  const now = perMonth(transactions, tree, from, to, today);
  const previousFrom = `${addMonths(monthOf(from), -12)}-01`;
  const previousTo = lastDay(addMonths(monthOf(to), -12));
  const before = perMonth(transactions, tree, previousFrom, previousTo, today);
  let change: Change | null = null;
  if (now !== null && before !== null && before > 0) {
    const ratio = now / before - 1;
    const percent = Math.round(Math.abs(ratio) * 100);
    change = {
      direction: Math.abs(ratio) < SAME ? 'same' : ratio > 0 ? 'more' : 'less',
      percent,
    };
  }

  const seen = new Set(inPeriod.map((t) => monthOf(t.date)));
  const last = monthOf(to) < monthOf(today) ? monthOf(to) : monthOf(today);
  const months: string[] = [];
  for (let m = monthOf(from); m <= last; m = addMonths(m, 1)) if (!seen.has(m)) months.push(m);

  return {
    income: flow.income,
    taxes: flow.taxes,
    spent: flow.spent,
    kept: minor(kept),
    keptRate: flow.savingRate,
    perMonth: now,
    previousPerMonth: before,
    change,
    missing: monthRanges(months),
  };
}
