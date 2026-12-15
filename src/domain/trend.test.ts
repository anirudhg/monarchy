import { describe, expect, it } from 'vitest';
import type { CategoryTree } from './categories';
import type { Category, CategoryKind, Id, IsoDate, Subcategory } from './model';
import { minor } from './money';
import { axisTicks, spendingTrend } from './trend';

function group(id: string, name: string, kind: CategoryKind, subs: string[]): CategoryTree {
  const base = { householdId: 'h', key: null, sortOrder: 0, archived: false };
  const category: Category = { ...base, id, name, kind };
  const subcategories = subs.map((sub): Subcategory => ({
    ...base,
    id: sub,
    categoryId: id,
    name: sub,
  }));
  return { category, subcategories };
}

const tree: CategoryTree[] = [
  group('income', 'Income', 'income', ['Paychecks']),
  group('food', 'Food & Dining', 'expense', ['Groceries', 'Coffee Shops']),
  group('home', 'Housing', 'expense', ['Rent']),
  group('save', 'Savings', 'saving', ['Brokerage']),
];

const tx = (date: IsoDate, subcategoryId: Id | null, dollars: number) => ({
  date,
  amount: minor(Math.round(dollars * 100)),
  subcategoryId,
});

const data = [
  tx('2025-12-30', 'Rent', -1000), // another year
  tx('2026-02-01', 'Rent', -1500),
  tx('2026-02-03', 'Groceries', -300),
  tx('2026-02-10', 'Paychecks', 5000),
  tx('2026-03-01', 'Rent', -1500),
  tx('2026-03-04', 'Groceries', -100),
  tx('2026-03-05', 'Brokerage', -700),
  tx('2026-04-02', 'Paychecks', 5000), // money in, nothing spent
  tx('2026-05-01', 'Rent', -1500),
  tx('2026-05-02', null, -50),
];

const dollars = (months: readonly { amount: number }[]) => months.map((m) => m.amount / 100);

describe('spendingTrend', () => {
  it('adds up spending by month for a year, counting months with data in the average', () => {
    const trend = spendingTrend(data, tree, { year: 2026, today: '2026-12-13', focus: null });
    expect(trend.months.map((m) => m.month)).toEqual([
      '2026-01',
      '2026-02',
      '2026-03',
      '2026-04',
      '2026-05',
      '2026-06',
      '2026-07',
      '2026-08',
      '2026-09',
      '2026-10',
      '2026-11',
      '2026-12',
    ]);
    expect(dollars(trend.months)).toEqual([0, 1800, 1600, 0, 1550, 0, 0, 0, 0, 0, 0, 0]);
    // January and June on have nothing in them; April had money in, so it counts as $0 spent.
    expect(trend.months.map((m) => m.counted)).toEqual([
      false,
      true,
      true,
      true,
      true,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
    ]);
    expect(trend.total).toBe(minor(495000));
    expect(trend.average).toBe(minor(123750));
  });

  it('follows one category, or uncategorized', () => {
    const food = spendingTrend(data, tree, {
      year: 2026,
      today: '2026-12-13',
      focus: { category: 'food' },
    });
    expect(dollars(food.months).slice(0, 6)).toEqual([0, 300, 100, 0, 0, 0]);
    expect(food.total).toBe(minor(40000));
    expect(food.average).toBe(minor(10000));

    const uncategorized = spendingTrend(data, tree, {
      year: 2026,
      today: '2026-12-13',
      focus: { category: null },
    });
    expect(uncategorized.total).toBe(minor(5000));
    expect(uncategorized.average).toBe(minor(1250));
  });

  it('follows one sub-category', () => {
    const coffee = spendingTrend(data, tree, {
      year: 2026,
      today: '2026-12-13',
      focus: { category: 'food', subcategory: 'Coffee Shops' },
    });
    const groceries = spendingTrend(data, tree, {
      year: 2026,
      today: '2026-12-13',
      focus: { category: 'food', subcategory: 'Groceries' },
    });
    const food = spendingTrend(data, tree, {
      year: 2026,
      today: '2026-12-13',
      focus: { category: 'food' },
    });
    // The sub-categories add up to their category, month by month.
    expect(coffee.months.map((m, i) => m.amount + (groceries.months[i]?.amount ?? 0))).toEqual(
      food.months.map((m) => m.amount),
    );
    expect(coffee.total + groceries.total).toBe(food.total);
    expect(coffee.total).toBe(minor(0));
    expect(dollars(groceries.months).slice(0, 4)).toEqual([0, 300, 100, 0]);
  });

  it('shows the month in progress but leaves it out of the average', () => {
    const trend = spendingTrend(data, tree, { year: 2026, today: '2026-05-20', focus: null });
    expect(trend.months[4]?.amount).toBe(minor(155000));
    expect(trend.months[4]?.counted).toBe(false);
    expect(trend.average).toBe(minor(113333));
  });

  it('has no average without a finished month with data', () => {
    expect(spendingTrend(data, tree, { year: 2027, today: '2026-12-13', focus: null })).toEqual(
      expect.objectContaining({ total: minor(0), average: null }),
    );
    const early = spendingTrend([tx('2026-02-01', 'Rent', -1500)], tree, {
      year: 2026,
      today: '2026-02-20',
      focus: null,
    });
    expect(early.average).toBeNull();
  });

  it('counts a refund against its month', () => {
    const trend = spendingTrend(
      [tx('2026-02-01', 'Groceries', -300), tx('2026-03-01', 'Groceries', 500)],
      tree,
      { year: 2026, today: '2026-12-13', focus: null },
    );
    expect(dollars(trend.months).slice(1, 3)).toEqual([300, 0]);
  });
});

describe('axisTicks', () => {
  it('steps by 1, 2, 2.5 or 5 times a power of ten, from zero to just above the top', () => {
    expect(axisTicks(180000)).toEqual([0, 100000, 200000]);
    expect(axisTicks(30000)).toEqual([0, 10000, 20000, 30000]);
    expect(axisTicks(41000)).toEqual([0, 20000, 40000, 60000]);
    expect(axisTicks(123)).toEqual([0, 50, 100, 150]);
  });

  it('still draws a scale with nothing on it', () => {
    expect(axisTicks(0)).toEqual([0, 10000]);
    expect(axisTicks(-500)).toEqual([0, 10000]);
  });
});
