import { describe, expect, it } from 'vitest';
import type { CategoryTree } from './categories';
import { cashFlow, sankeyLayout } from './cashFlow';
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
  group('income', 'Income', 'income', ['Paychecks', 'Interest']),
  group('food', 'Food & Dining', 'expense', ['Groceries', 'Coffee Shops']),
  group('home', 'Housing', 'expense', ['Rent']),
  group('fun', 'Travel & Lifestyle', 'expense', ['Hobbies']),
  group('moves', 'Transfers', 'transfer', ['Credit Card Payment']),
  group('save', 'Savings', 'saving', ['Brokerage', 'Retirement']),
];

const tx = (subcategoryId: Id | null, dollars: number) => ({
  amount: minor(Math.round(dollars * 100)),
  subcategoryId,
});

const summary = (nodes: readonly { label: string; amount: number }[]) =>
  nodes.map((n) => [n.label, n.amount / 100]);

describe('cashFlow', () => {
  it('splits money in by source and money out by where it went, with what was left', () => {
    const flow = cashFlow(
      [
        tx('Paychecks', 5000),
        tx('Interest', 20),
        tx('Rent', -1500),
        tx('Groceries', -300),
        tx('Groceries', 40), // a refund
        tx('Brokerage', -1000),
        tx('Credit Card Payment', -800), // only one side of a transfer
        tx(null, -60),
        tx(null, 900), // an uncategorized check deposited
      ],
      tree,
    );
    // Uncategorized money in outweighs money out: it's negative spending, shown as money in
    // to check. Transfers that don't net to zero are money out to check.
    expect(summary(flow.left)).toEqual([
      ['Paychecks', 5000],
      ['Interest', 20],
      ['Uncategorized', 840],
    ]);
    expect(flow.left.map((n) => n.check)).toEqual([false, false, true]);
    expect(summary(flow.right)).toEqual([
      ['Housing', 1500],
      ['Transfers', 800],
      ['Food & Dining', 260],
      ['Savings', 1000],
      ['Left over', 2300],
    ]);
    expect(flow.right.map((n) => [n.kind, n.check])).toEqual([
      ['spending', false],
      ['spending', true],
      ['spending', false],
      ['saving', false],
      ['leftOver', false],
    ]);
    expect(flow.income / 100).toBe(5020);
    // 1500 + 800 + 260 - 840
    expect(flow.spent / 100).toBe(1720);
    expect(flow.saved / 100).toBe(1000);
    // (income - spending) / income
    expect(Math.round((flow.savingRate ?? 0) * 1000)).toBe(657);
  });

  it('balances an overspent period with money from savings', () => {
    const flow = cashFlow([tx('Paychecks', 1000), tx('Rent', -1500)], tree);
    expect(summary(flow.left)).toEqual([
      ['Paychecks', 1000],
      ['From savings', 500],
    ]);
    expect(summary(flow.right)).toEqual([['Housing', 1500]]);
    expect(flow.left[1]?.kind).toBe('fromSavings');
    expect(Math.round((flow.savingRate ?? 0) * 100)).toBe(-50);
  });

  it('folds small categories into Other', () => {
    const flow = cashFlow(
      [tx('Paychecks', 1000), tx('Rent', -500), tx('Groceries', -50), tx('Hobbies', -20)],
      tree,
      { maxCategories: 1 },
    );
    expect(summary(flow.right)).toEqual([
      ['Housing', 500],
      ['Other', 70],
      ['Left over', 430],
    ]);
    expect(flow.right[1]?.subcategoryIds).toEqual(['Groceries', 'Coffee Shops', 'Hobbies']);
  });

  it('splits an opened category into its sub-categories, in place', () => {
    const flow = cashFlow(
      [tx('Paychecks', 1000), tx('Rent', -500), tx('Groceries', -50), tx('Coffee Shops', -20)],
      tree,
      { expanded: ['food'] },
    );
    expect(summary(flow.right)).toEqual([
      ['Housing', 500],
      ['Groceries', 50],
      ['Coffee Shops', 20],
      ['Left over', 430],
    ]);
    expect(flow.right[1]?.parent).toEqual({ id: 'food', name: 'Food & Dining' });
    expect(flow.right[1]?.subcategoryIds).toEqual(['Groceries']);
  });

  it('is empty with no money in or out', () => {
    const flow = cashFlow([], tree);
    expect(flow.left).toEqual([]);
    expect(flow.right).toEqual([]);
    expect(flow.savingRate).toBeNull();
  });
});

describe('sankeyLayout', () => {
  const layout = sankeyLayout([300, 100], [200, 150, 30, 20], {
    valueHeight: 400,
    minSlot: 40,
    gap: 10,
  });

  it('sizes each box by its share of the total', () => {
    expect(layout.right.map((n) => n.height)).toEqual([200, 150, 30, 20]);
    expect(layout.left.map((n) => n.height)).toEqual([300, 100]);
    expect(layout.trunk.height).toBe(400);
  });

  it('gives small boxes room for their labels, without overlaps', () => {
    for (const side of [layout.left, layout.right]) {
      side.slice(1).forEach((node, i) => {
        const before = side[i];
        if (!before) throw new Error('missing');
        expect(node.slot).toBeGreaterThanOrEqual(before.slot + Math.max(before.height, 40) + 10);
      });
    }
    expect(layout.height).toBeGreaterThanOrEqual(
      (layout.right.at(-1)?.slot ?? 0) + Math.max(layout.right.at(-1)?.height ?? 0, 40),
    );
  });

  it('joins each box to its own piece of the trunk, in order', () => {
    expect(layout.right.map((n) => n.trunkY - layout.trunk.y)).toEqual([0, 200, 350, 380]);
    expect(layout.left.map((n) => n.trunkY - layout.trunk.y)).toEqual([0, 300]);
  });
});
