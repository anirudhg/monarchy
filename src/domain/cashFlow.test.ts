import { describe, expect, it } from 'vitest';
import type { CategoryTree } from './categories';
import { cashFlow, sankeyLayout } from './cashFlow';
import type { Category, CategoryKind, Id, Subcategory } from './model';
import { minor } from './money';

function group(id: string, name: string, kind: CategoryKind, subs: string[]): CategoryTree {
  const base = { householdId: 'h', sortOrder: 0, archived: false };
  const category: Category = { ...base, id, key: null, name, kind };
  const subcategories = subs.map((sub): Subcategory => ({
    ...base,
    id: sub,
    // The built-in Taxes sub-category is found by its key, whatever it's called.
    key: sub === 'Taxes' ? 'taxes' : null,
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
  group('money', 'Financial', 'expense', ['Insurance', 'Taxes']),
  group('moves', 'Transfers', 'transfer', ['Credit Card Payment']),
  group('save', 'Savings', 'saving', ['Brokerage', 'Retirement']),
];

const tx = (subcategoryId: Id | null, dollars: number) => ({
  amount: minor(Math.round(dollars * 100)),
  subcategoryId,
});

const summary = (nodes: readonly { label: string; amount: number }[]) =>
  nodes.map((n) => [n.label, n.amount / 100]);

const month = [
  tx('Paychecks', 5000),
  tx('Interest', 20),
  tx('Taxes', -700), // an estimated tax payment
  tx('Rent', -1500),
  tx('Groceries', -300),
  tx('Groceries', 40), // a refund
  tx('Coffee Shops', -20),
  tx('Insurance', -100),
  tx('Brokerage', -1000),
  tx('Retirement', -500),
  tx('Credit Card Payment', -800), // only one side of a transfer
  tx(null, -60),
  tx(null, 900), // an uncategorized check deposited
];

describe('cashFlow', () => {
  it('splits money in by source, and money out into taxes, savings and expenses', () => {
    const flow = cashFlow(month, tree);
    // Uncategorized money in outweighs money out: it's negative spending, shown as money in
    // to check.
    expect(summary(flow.left)).toEqual([
      ['Paychecks', 5000],
      ['Interest', 20],
      ['Uncategorized', 840],
    ]);
    expect(flow.left.map((n) => [n.check, n.negative])).toEqual([
      [false, false],
      [false, false],
      [true, true],
    ]);
    // Transfers that don't net to zero stay out of Expenses, as their own box to check.
    expect(summary(flow.right)).toEqual([
      ['Taxes', 700],
      ['Savings', 1500],
      ['Expenses', 1880],
      ['Transfers', 800],
      ['Left over', 980],
    ]);
    expect(flow.right.map((n) => [n.kind, n.check])).toEqual([
      ['tax', false],
      ['saving', false],
      ['spending', false],
      ['spending', true],
      ['leftOver', false],
    ]);
    expect(flow.right.map((n) => n.opens)).toEqual([
      null,
      { key: 'savings', into: 'sub-categories' },
      { key: 'expenses', into: 'categories' },
      { key: 'cat:moves', into: 'sub-categories' },
      null,
    ]);
    // Expenses' transactions are its categories', without taxes.
    expect(flow.right[2]?.subcategoryIds).toEqual([
      'Rent',
      'Groceries',
      'Coffee Shops',
      'Insurance',
    ]);
    expect(flow.income / 100).toBe(5020);
    expect(flow.taxes / 100).toBe(700);
    // Expenses, transfers and uncategorized, netted: 1880 + 800 - 840
    expect(flow.spent / 100).toBe(1840);
    expect(flow.saved / 100).toBe(1500);
    // (income - taxes - spent) / income
    expect(Math.round((flow.savingRate ?? 0) * 1000)).toBe(494);
  });

  it('splits Expenses into categories, and a category into its sub-categories', () => {
    const categories = cashFlow(month, tree, { open: ['expenses'] });
    expect(summary(categories.right)).toEqual([
      ['Taxes', 700],
      ['Savings', 1500],
      ['Housing', 1500],
      ['Food & Dining', 280],
      ['Financial', 100],
      ['Transfers', 800],
      ['Left over', 980],
    ]);
    expect(categories.right[2]?.parent).toEqual({ key: 'expenses', name: 'Expenses' });
    expect(categories.right[2]?.opens).toEqual({ key: 'cat:home', into: 'sub-categories' });

    const subs = cashFlow(month, tree, { open: ['expenses', 'cat:food'] });
    expect(summary(subs.right).slice(2, 6)).toEqual([
      ['Housing', 1500],
      ['Groceries', 260],
      ['Coffee Shops', 20],
      ['Financial', 100],
    ]);
    expect(subs.right[3]?.parent).toEqual({ key: 'cat:food', name: 'Food & Dining' });
    expect(subs.right[3]?.subcategoryIds).toEqual(['Groceries']);

    // A split category inside a closed Expenses stays hidden.
    expect(summary(cashFlow(month, tree, { open: ['cat:food'] }).right)).toEqual(
      summary(cashFlow(month, tree).right),
    );
  });

  it('splits Savings and Transfers into their sub-categories', () => {
    const flow = cashFlow(month, tree, { open: ['savings', 'cat:moves'] });
    expect(summary(flow.right)).toEqual([
      ['Taxes', 700],
      ['Brokerage', 1000],
      ['Retirement', 500],
      ['Expenses', 1880],
      ['Credit Card Payment', 800],
      ['Left over', 980],
    ]);
    expect(flow.right[1]?.parent).toEqual({ key: 'savings', name: 'Savings' });
    expect(flow.right[4]?.check).toBe(true);
  });

  it('shows a tax refund bigger than taxes paid as money in', () => {
    const flow = cashFlow([tx('Paychecks', 1000), tx('Taxes', -100), tx('Taxes', 400)], tree);
    expect(summary(flow.left)).toEqual([
      ['Paychecks', 1000],
      ['Taxes', 300],
    ]);
    expect(flow.left[1]).toMatchObject({ kind: 'tax', negative: true, check: false });
    expect(flow.taxes / 100).toBe(-300);
  });

  it('balances an overspent period with money from savings', () => {
    const flow = cashFlow([tx('Paychecks', 1000), tx('Rent', -1500)], tree);
    expect(summary(flow.left)).toEqual([
      ['Paychecks', 1000],
      ['From savings', 500],
    ]);
    expect(summary(flow.right)).toEqual([['Expenses', 1500]]);
    expect(flow.left[1]?.kind).toBe('fromSavings');
    expect(Math.round((flow.savingRate ?? 0) * 100)).toBe(-50);
  });

  it('folds small categories into Other', () => {
    const flow = cashFlow(
      [tx('Paychecks', 1000), tx('Rent', -500), tx('Groceries', -50), tx('Hobbies', -20)],
      tree,
      { open: ['expenses'], maxCategories: 1 },
    );
    expect(summary(flow.right)).toEqual([
      ['Housing', 500],
      ['Other', 70],
      ['Left over', 430],
    ]);
    expect(flow.right[1]?.subcategoryIds).toEqual(['Groceries', 'Coffee Shops', 'Hobbies']);
    expect(flow.right[1]?.parent).toEqual({ key: 'expenses', name: 'Expenses' });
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
