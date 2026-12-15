import { categoryBreakdown, subcategoryBreakdown } from './breakdown';
import type { CategoryTree } from './categories';
import type { Id, IsoDate, Transaction } from './model';
import { minor, type Minor } from './money';

/**
 * What the trend follows: everything spent (null), one category (null id: uncategorized), or
 * one of a category's sub-categories.
 */
export type TrendFocus = { category: Id | null; subcategory?: Id } | null;

export interface TrendMonth {
  /** "YYYY-MM". */
  month: string;
  /** Spent, as the spending report counts it. */
  amount: Minor;
  /** Whether it's in the average: a finished month with anything in it. */
  counted: boolean;
}

export interface Trend {
  /** January to December. */
  months: TrendMonth[];
  total: Minor;
  /** Per counted month; null with none. */
  average: Minor | null;
}

type Spend = Pick<Transaction, 'date' | 'amount' | 'subcategoryId'>;

/**
 * Spending month by month over a year, counted as the spending report counts it. The average
 * leaves out months with nothing in them (before the first import, or ahead) and the month in
 * progress, so neither pulls it down; a month with only money in counts as nothing spent.
 */
export function spendingTrend(
  transactions: readonly Spend[],
  tree: readonly CategoryTree[],
  { year, today, focus }: { year: number; today: IsoDate; focus: TrendFocus },
): Trend {
  const byMonth = new Map<string, Spend[]>();
  for (const t of transactions) {
    const month = t.date.slice(0, 7);
    if (!month.startsWith(`${String(year)}-`)) continue;
    const list = byMonth.get(month) ?? [];
    list.push(t);
    byMonth.set(month, list);
  }
  const thisMonth = today.slice(0, 7);
  const months = Array.from({ length: 12 }, (_, index): TrendMonth => {
    const month = `${String(year)}-${String(index + 1).padStart(2, '0')}`;
    const list = byMonth.get(month) ?? [];
    const amount = followed(list, tree, focus);
    return { month, amount, counted: list.length > 0 && month < thisMonth };
  });
  const counted = months.filter((m) => m.counted);
  const sum = (list: readonly TrendMonth[]) => list.reduce((s, m) => s + m.amount, 0);
  return {
    months,
    total: minor(sum(months)),
    average: counted.length === 0 ? null : minor(Math.round(sum(counted) / counted.length)),
  };
}

/** What a month's transactions come to for what the trend follows. */
function followed(list: readonly Spend[], tree: readonly CategoryTree[], focus: TrendFocus): Minor {
  if (focus === null) return categoryBreakdown(list, tree).total;
  const { category, subcategory } = focus;
  const rows =
    subcategory !== undefined && category !== null
      ? subcategoryBreakdown(list, tree, category).rows
      : categoryBreakdown(list, tree).rows;
  const id = subcategory ?? category;
  return rows.find((row) => row.id === id)?.amount ?? minor(0);
}

/**
 * Gridlines for amounts up to `max`, in minor units: zero, then about three even steps of 1, 2,
 * 2.5 or 5 times a power of ten, the last at or just above `max`. A scale with nothing on it
 * runs to 100 (in major units, for a currency with cents).
 */
export function axisTicks(max: number): number[] {
  if (max <= 0) return [0, 10000];
  const rough = max / 3;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = ([1, 2, 2.5, 5, 10].find((m) => m * power >= rough) ?? 10) * power;
  const count = Math.ceil(max / step - 1e-9);
  return Array.from({ length: count + 1 }, (_, i) => i * step);
}
