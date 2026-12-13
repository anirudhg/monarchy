import { describe, expect, it } from 'vitest';
import { categoryBreakdown, periodRange, shiftPeriod, subcategoryBreakdown } from './breakdown';
import type { CategoryTree } from './categories';
import type { Category, CategoryKind, Id, Subcategory } from './model';
import { minor } from './money';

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
  group('fun', 'Travel & Lifestyle', 'expense', ['Hobbies']),
  group('moves', 'Transfers', 'transfer', ['Credit Card Payment']),
  group('save', 'Savings', 'saving', ['Brokerage']),
];

const tx = (subcategoryId: Id | null, dollars: number) => ({
  amount: minor(Math.round(dollars * 100)),
  subcategoryId,
});

describe('categoryBreakdown', () => {
  it('ranks spending by category, largest first, with each share of the total', () => {
    const result = categoryBreakdown(
      [
        tx('Rent', -1500),
        tx('Groceries', -300),
        tx('Coffee Shops', -100),
        tx('Groceries', 40), // a refund
        tx(null, -60),
      ],
      tree,
    );
    expect(result.total).toBe(minor(192000));
    expect(result.rows.map((r) => [r.name, r.amount, Math.round((r.share ?? 0) * 1000)])).toEqual([
      ['Housing', minor(150000), 781],
      ['Food & Dining', minor(36000), 188],
      ['Uncategorized', minor(6000), 31],
    ]);
    expect(result.rows.map((r) => r.id)).toEqual(['home', 'food', null]);
  });

  it('leaves out income and savings, but counts transfers that don’t net to zero', () => {
    const result = categoryBreakdown(
      [
        tx('Paychecks', 5000),
        tx('Credit Card Payment', -800),
        tx('Brokerage', -1000),
        tx('Hobbies', -50),
      ],
      tree,
    );
    expect(result.rows.map((r) => [r.name, r.amount / 100])).toEqual([
      ['Transfers', 800],
      ['Travel & Lifestyle', 50],
    ]);
    expect(result.total).toBe(minor(85000));
  });

  it('drops transfers that net to zero, and categories refunded in full', () => {
    const result = categoryBreakdown(
      [
        tx('Credit Card Payment', -800),
        tx('Credit Card Payment', 800),
        tx('Hobbies', -30),
        tx('Hobbies', 30),
      ],
      tree,
    );
    expect(result.rows).toEqual([]);
  });

  it('counts uncategorized money in full, so money in shows as negative spending', () => {
    const result = categoryBreakdown([tx(null, -20), tx(null, 900), tx('Hobbies', -100)], tree);
    expect(result.rows.map((r) => [r.name, r.amount / 100, r.share])).toEqual([
      ['Travel & Lifestyle', 100, 1],
      ['Uncategorized', -880, null],
    ]);
    expect(result.total / 100).toBe(-780);
  });

  it('is empty with nothing spent', () => {
    expect(categoryBreakdown([], tree)).toEqual({ total: minor(0), rows: [] });
  });
});

describe('subcategoryBreakdown', () => {
  it('keeps transfers that don’t net to zero, either way', () => {
    const out = subcategoryBreakdown([tx('Credit Card Payment', -800)], tree, 'moves');
    expect(out.rows.map((r) => [r.name, r.amount / 100])).toEqual([['Credit Card Payment', 800]]);
    const back = subcategoryBreakdown([tx('Credit Card Payment', 300)], tree, 'moves');
    expect(back.rows.map((r) => [r.name, r.amount / 100])).toEqual([['Credit Card Payment', -300]]);
  });

  it('ranks one category’s sub-categories', () => {
    const result = subcategoryBreakdown(
      [tx('Coffee Shops', -100), tx('Groceries', -300), tx('Rent', -1500)],
      tree,
      'food',
    );
    expect(result.total).toBe(minor(40000));
    expect(result.rows.map((r) => [r.id, r.name, r.share])).toEqual([
      ['Groceries', 'Groceries', 0.75],
      ['Coffee Shops', 'Coffee Shops', 0.25],
    ]);
  });
});

describe('periods', () => {
  it('gives the dates of a month or a year', () => {
    expect(periodRange('month', '2026-02-14')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(periodRange('year', '2026-02-14')).toEqual({ from: '2026-01-01', to: '2026-12-31' });
  });

  it('steps back and forward, across years', () => {
    expect(shiftPeriod('month', '2026-01-31', -1)).toBe('2025-12-01');
    expect(shiftPeriod('month', '2026-12-05', 1)).toBe('2027-01-01');
    expect(shiftPeriod('year', '2026-06-15', -1)).toBe('2025-01-01');
  });
});
