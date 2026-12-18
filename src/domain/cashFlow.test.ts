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
  it('splits money in by source, money out into taxes, savings and expenses, and expenses by category', () => {
    const flow = cashFlow(month, tree);
    // Uncategorized money in outweighs money out: negative spending, shown as money in.
    expect(summary(flow.left)).toEqual([
      ['Paychecks', 5000],
      ['Interest', 20],
      ['Uncategorized', 840],
    ]);
    expect(flow.left.map((n) => n.negative)).toEqual([false, false, true]);
    expect(summary(flow.right)).toEqual([
      ['Taxes', 700],
      ['Savings', 1500],
      ['Expenses', 2680],
      ['Left over', 980],
    ]);
    expect(flow.right.map((n) => n.kind)).toEqual(['tax', 'saving', 'spending', 'leftOver']);
    // Transfers that don't net to zero are an expense category like any other.
    expect(summary(flow.expenses)).toEqual([
      ['Housing', 1500],
      ['Transfers', 800],
      ['Food & Dining', 280],
      ['Financial', 100],
    ]);
    expect(flow.expenses.map((n) => n.opens)).toEqual([
      'cat:home',
      'cat:moves',
      'cat:food',
      'cat:money',
    ]);
    expect(flow.right.map((n) => n.opens)).toEqual([null, 'savings', null, null]);
    // Expenses' transactions are its categories', without taxes.
    expect(flow.right[2]?.subcategoryIds).toEqual([
      'Rent',
      'Credit Card Payment',
      'Groceries',
      'Coffee Shops',
      'Insurance',
    ]);
    expect(flow.income / 100).toBe(5020);
    expect(flow.taxes / 100).toBe(700);
    // Expenses, netted with the uncategorized money in: 2680 - 840
    expect(flow.spent / 100).toBe(1840);
    expect(flow.saved / 100).toBe(1500);
    // (income - taxes - spent) / income
    expect(Math.round((flow.savingRate ?? 0) * 1000)).toBe(494);
  });

  it('counts uncategorized spending as an expense category', () => {
    const flow = cashFlow([tx('Paychecks', 1000), tx('Rent', -100), tx(null, -60)], tree);
    expect(summary(flow.expenses)).toEqual([
      ['Housing', 100],
      ['Uncategorized', 60],
    ]);
    expect(flow.expenses[1]?.opens).toBeNull();
    expect(flow.right[0]?.subcategoryIds).toEqual(['Rent', null]);
  });

  it('splits a category into its sub-categories, in place', () => {
    const flow = cashFlow(month, tree, { open: ['cat:food'] });
    expect(summary(flow.expenses)).toEqual([
      ['Housing', 1500],
      ['Transfers', 800],
      ['Groceries', 260],
      ['Coffee Shops', 20],
      ['Financial', 100],
    ]);
    expect(flow.expenses[2]?.parent).toEqual({ key: 'cat:food', name: 'Food & Dining' });
    expect(flow.expenses[2]?.subcategoryIds).toEqual(['Groceries']);
    expect(flow.expenses[0]?.parent).toBeNull();
  });

  it('splits Savings into its sub-categories, in place', () => {
    const flow = cashFlow(month, tree, { open: ['savings'] });
    expect(summary(flow.right)).toEqual([
      ['Taxes', 700],
      ['Brokerage', 1000],
      ['Retirement', 500],
      ['Expenses', 2680],
      ['Left over', 980],
    ]);
    expect(flow.right[1]?.parent).toEqual({ key: 'savings', name: 'Savings' });
  });

  it('shows a tax refund bigger than taxes paid as money in', () => {
    const flow = cashFlow([tx('Paychecks', 1000), tx('Taxes', -100), tx('Taxes', 400)], tree);
    expect(summary(flow.left)).toEqual([
      ['Paychecks', 1000],
      ['Taxes', 300],
    ]);
    expect(flow.left[1]).toMatchObject({ kind: 'tax', negative: true });
    expect(flow.taxes / 100).toBe(-300);
  });

  it('shows income that came out negative on the money-out side', () => {
    // ESPP took $300 from pay against Equity, with no shares sold this month.
    const withEquity = [...tree, group('income2', 'Shares', 'income', ['Equity'])];
    const flow = cashFlow(
      [tx('Paychecks', 5000), tx('Equity', -300), tx('Rent', -1500)],
      withEquity,
    );
    expect(summary(flow.left)).toEqual([['Paychecks', 5000]]);
    expect(summary(flow.right)).toEqual([
      ['Equity', 300],
      ['Expenses', 1500],
      ['Left over', 3200],
    ]);
    expect(flow.right[0]).toMatchObject({
      kind: 'income',
      negative: true,
      subcategoryIds: ['Equity'],
    });
    expect(flow.income).toBe(500000);
  });

  it('balances an overspent period with a deficit', () => {
    const flow = cashFlow([tx('Paychecks', 1000), tx('Rent', -1500)], tree);
    expect(summary(flow.left)).toEqual([
      ['Paychecks', 1000],
      ['Deficit', 500],
    ]);
    expect(summary(flow.right)).toEqual([['Expenses', 1500]]);
    expect(summary(flow.expenses)).toEqual([['Housing', 1500]]);
    expect(flow.left[1]?.kind).toBe('deficit');
    expect(Math.round((flow.savingRate ?? 0) * 100)).toBe(-50);
  });

  it('shows every category, however small', () => {
    const names = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'];
    const wide = [
      group('income', 'Income', 'income', ['Paychecks']),
      ...names.map((name) => group(name, name, 'expense', [`${name} sub`])),
    ];
    const flow = cashFlow(
      [tx('Paychecks', 1000), ...names.map((name, i) => tx(`${name} sub`, -(90 - i * 10)))],
      wide,
    );
    expect(summary(flow.expenses).map(([label]) => label)).toEqual(names);
  });

  it('is empty with no money in or out', () => {
    const flow = cashFlow([], tree);
    expect(flow.left).toEqual([]);
    expect(flow.right).toEqual([]);
    expect(flow.expenses).toEqual([]);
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

  it('can give the middle column more room, for a label with a third line', () => {
    const roomy = sankeyLayout([300, 10], [300, 10], {
      valueHeight: 310,
      minSlot: 40,
      rightMinSlot: 56,
      gap: 10,
    });
    const slots = (side: readonly { slot: number }[]) =>
      side.slice(1).map((n, i) => n.slot - (side[i]?.slot ?? 0));
    // After a 300 box comes a gap; the small box's own slot is what differs.
    expect(slots(roomy.left)).toEqual([310]);
    expect(slots(roomy.right)).toEqual([310]);
    expect(roomy.height).toBe(Math.max(300 + 10 + 40, 300 + 10 + 56));
    const [, small] = roomy.right;
    expect(small && small.y - small.slot).toBe((56 - 10) / 2);
    const [, left] = roomy.left;
    expect(left && left.y - left.slot).toBe((40 - 10) / 2);
  });

  it('joins each box to its own piece of the trunk, in order', () => {
    expect(layout.right.map((n) => n.trunkY - layout.trunk.y)).toEqual([0, 200, 350, 380]);
    expect(layout.left.map((n) => n.trunkY - layout.trunk.y)).toEqual([0, 300]);
  });

  it('branches one box into a column of its own, sliced in order and centered on it', () => {
    const branched = sankeyLayout([300, 100], [200, 150, 30, 20], {
      valueHeight: 400,
      minSlot: 40,
      gap: 10,
      branch: { from: 1, values: [100, 30, 20] },
    });
    const parent = branched.right[1];
    if (!parent) throw new Error('missing');
    expect(branched.branch.map((n) => n.height)).toEqual([100, 30, 20]);
    expect(branched.branch.map((n) => n.trunkY - parent.y)).toEqual([0, 100, 130]);
    const first = branched.branch[0];
    const last = branched.branch.at(-1);
    if (!first || !last) throw new Error('missing');
    const middle = (first.slot + last.slot + Math.max(last.height, 40)) / 2;
    expect(middle).toBeCloseTo(parent.y + parent.height / 2);
    expect(branched.height).toBeGreaterThanOrEqual(last.slot + Math.max(last.height, 40));
  });

  it('moves everything down when a tall branch would start above the top', () => {
    const branched = sankeyLayout([100], [100], {
      valueHeight: 100,
      minSlot: 40,
      gap: 10,
      branch: { from: 0, values: [10, 10, 10, 10, 10, 10, 10, 10, 10, 10] },
    });
    expect(Math.min(...branched.branch.map((n) => n.slot))).toBe(0);
    expect(branched.trunk.y).toBeGreaterThan(0);
    expect(branched.right[0]?.y).toBe(branched.trunk.y);
    expect(branched.height).toBe(10 * 40 + 9 * 10);
  });
});
