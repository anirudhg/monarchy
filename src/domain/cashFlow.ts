import { categoryBreakdown, subcategoryBreakdown, type BreakdownRow } from './breakdown';
import type { CategoryTree } from './categories';
import type { Id, Transaction } from './model';
import { minor, negate, type Minor } from './money';

export type FlowKind =
  'income' | 'fromSavings' | 'tax' | 'spending' | 'saving' | 'leftOver' | 'check';

/** Groups on the money-out side that split open. */
export const EXPENSES = 'expenses';
export const SAVINGS = 'savings';
/** The built-in Taxes sub-category, found by key so a rename keeps it. */
const TAXES_KEY = 'taxes';

/** A box in the cash flow diagram. */
export interface FlowNode {
  key: string;
  label: string;
  kind: FlowKind;
  /** Positive: a negative amount moves the box to the other side, marked `negative`. */
  amount: Minor;
  /** Money out that came out negative, shown on the money-in side. */
  negative: boolean;
  /** Something to look at: uncategorized money in, or transfers that don't net to zero. */
  check: boolean;
  /** What it splits into, by the key to add to `open`. */
  opens: { key: string; into: 'categories' | 'sub-categories' } | null;
  /** For a box split out of another: that box. */
  parent: { key: string; name: string } | null;
  /** The transactions behind it, as sub-categories (null: uncategorized). Empty for computed boxes. */
  subcategoryIds: (Id | null)[];
}

export interface CashFlow {
  /**
   * Money in: income sources, then money out that came out negative (a tax refund, or an
   * uncategorized deposit to check), then "From savings" when more went out than came in.
   */
  left: FlowNode[];
  /** Money out: taxes, savings, expenses, transfers and uncategorized, then what was left. */
  right: FlowNode[];
  income: Minor;
  /** Net: negative when refunds outweigh payments. */
  taxes: Minor;
  /** Expenses, transfers and uncategorized, netted; taxes left out. */
  spent: Minor;
  saved: Minor;
  /** (income - taxes - spent) / income; null with no income. */
  savingRate: number | null;
}

type Flow = Pick<Transaction, 'amount' | 'subcategoryId'>;

/**
 * Where the money came from and went. Money in is income, by sub-category. Money out is
 * grouped as Taxes (the built-in Taxes sub-category), Savings (saving categories) and
 * Expenses (expense categories), each splitting open via `open`: Expenses into categories,
 * a category or Savings into sub-categories. Transfers and uncategorized money count in full
 * as their own boxes, never inside Expenses, so a transfer that doesn't net to zero or
 * uncategorized money in shows (decisions 0016, 0017). A Sankey can't draw a negative flow,
 * so negative money out goes on the money-in side. Past `maxCategories` the smallest expense
 * categories fold into "Other".
 */
export function cashFlow(
  transactions: readonly Flow[],
  tree: readonly CategoryTree[],
  { maxCategories = 7, open = [] }: { maxCategories?: number; open?: readonly string[] } = {},
): CashFlow {
  const isOpen = (key: string) => open.includes(key);
  const taxIds = new Set(
    tree.flatMap(({ subcategories }) =>
      subcategories.filter((s) => s.key === TAXES_KEY).map((s) => s.id),
    ),
  );
  // Everything but taxes, which get their own box.
  const spendTree = tree.map((g) => ({
    ...g,
    subcategories: g.subcategories.filter((s) => !taxIds.has(s.id)),
  }));
  const kindOf = new Map<Id, CategoryTree['category']['kind']>();
  for (const { category, subcategories } of tree)
    for (const sub of subcategories) kindOf.set(sub.id, category.kind);

  const incomeBySub = new Map<Id, number>();
  let taxCents = 0;
  for (const t of transactions) {
    if (t.subcategoryId === null) continue;
    if (taxIds.has(t.subcategoryId)) taxCents -= t.amount;
    else if (kindOf.get(t.subcategoryId) === 'income')
      incomeBySub.set(t.subcategoryId, (incomeBySub.get(t.subcategoryId) ?? 0) + t.amount);
  }

  const left: FlowNode[] = [];
  for (const group of tree) {
    if (group.category.kind !== 'income') continue;
    for (const sub of group.subcategories) {
      const cents = incomeBySub.get(sub.id) ?? 0;
      if (cents > 0) left.push(node(`in:${sub.id}`, sub.name, 'income', cents, [sub.id]));
    }
  }
  left.sort((a, b) => b.amount - a.amount);
  const income = left.reduce((sum, n) => sum + n.amount, 0);

  const right: FlowNode[] = [];
  const negatives: FlowNode[] = [];
  // Money out goes on the right; negative money out goes on the left.
  const place = (n: FlowNode) => {
    if (n.amount > 0) right.push(n);
    else if (n.amount < 0) negatives.push({ ...n, amount: negate(n.amount), negative: true });
  };

  // Taxes.
  if (taxCents !== 0) place(node('taxes', 'Taxes', 'tax', taxCents, [...taxIds]));

  // Savings, by sub-category.
  const savings = tree
    .filter(({ category }) => category.kind === 'saving')
    .flatMap(({ category }) => subcategoryBreakdown(transactions, tree, category.id).rows)
    .sort((a, b) => b.amount - a.amount);
  const savedCents = savings.reduce((sum, row) => sum + row.amount, 0);
  if (savedCents > 0) {
    if (isOpen(SAVINGS)) {
      for (const row of savings)
        right.push(within(row, 'saving', { key: SAVINGS, name: 'Savings' }, [row.id]));
    } else {
      right.push({
        ...node(
          SAVINGS,
          'Savings',
          'saving',
          savedCents,
          savings.map((row) => row.id),
        ),
        opens: { key: SAVINGS, into: 'sub-categories' },
      });
    }
  }

  // Expenses, by category, then transfers and uncategorized on their own.
  const spending = categoryBreakdown(transactions, spendTree);
  const categoryKind = (row: BreakdownRow) =>
    row.id === null ? null : spendTree.find((g) => g.category.id === row.id)?.category.kind;
  const expenses = spending.rows.filter((row) => categoryKind(row) === 'expense');
  const expensesCents = expenses.reduce((sum, row) => sum + row.amount, 0);
  const categoryBox = (row: BreakdownRow, id: Id, parent: FlowNode['parent']): FlowNode[] => {
    const key = `cat:${id}`;
    if (isOpen(key)) {
      return subcategoryBreakdown(transactions, spendTree, id).rows.map((sub) =>
        within(sub, 'spending', { key, name: row.name }, [sub.id]),
      );
    }
    return [
      {
        ...within(row, 'spending', parent, subcategoriesOf(spendTree, id)),
        key,
        opens: { key, into: 'sub-categories' },
      },
    ];
  };
  if (expensesCents > 0) {
    if (isOpen(EXPENSES)) {
      const parent = { key: EXPENSES, name: 'Expenses' };
      const folded = expenses.slice(maxCategories);
      for (const row of expenses.slice(0, maxCategories))
        if (row.id !== null) right.push(...categoryBox(row, row.id, parent));
      if (folded.length > 0) {
        right.push({
          ...node(
            'other',
            'Other',
            'spending',
            folded.reduce((sum, row) => sum + row.amount, 0),
            folded.flatMap((row) => (row.id === null ? [] : subcategoriesOf(spendTree, row.id))),
          ),
          parent,
        });
      }
    } else {
      right.push({
        ...node(
          EXPENSES,
          'Expenses',
          'spending',
          expensesCents,
          expenses.flatMap((row) => (row.id === null ? [] : subcategoriesOf(spendTree, row.id))),
        ),
        opens: { key: EXPENSES, into: 'categories' },
      });
    }
  }
  for (const row of spending.rows) {
    if (categoryKind(row) === 'expense') continue;
    const boxes =
      row.id === null
        ? [node('uncategorized', row.name, 'spending', row.amount, [null], row.check)]
        : categoryBox(row, row.id, null);
    for (const box of boxes) place(box);
  }

  // Negative money out, as money in: a tax refund, or spending to check.
  left.push(
    ...negatives
      .map((n): FlowNode => (n.kind === 'tax' ? n : { ...n, kind: 'check', check: true }))
      .sort((a, b) => b.amount - a.amount),
  );
  const moneyIn = left.reduce((sum, n) => sum + n.amount, 0);
  const out = right.reduce((sum, n) => sum + n.amount, 0);
  if (moneyIn > out) right.push(node('left', 'Left over', 'leftOver', moneyIn - out, []));
  if (out > moneyIn) {
    left.push(node('fromSavings', 'From savings', 'fromSavings', out - moneyIn, []));
  }

  return {
    left,
    right,
    income: minor(income),
    taxes: minor(taxCents),
    spent: spending.total,
    saved: minor(Math.max(savedCents, 0)),
    savingRate: income > 0 ? (income - taxCents - spending.total) / income : null,
  };
}

function node(
  key: string,
  label: string,
  kind: FlowKind,
  cents: number,
  subcategoryIds: (Id | null)[],
  check = false,
): FlowNode {
  return {
    key,
    label,
    kind,
    amount: minor(cents),
    negative: false,
    check,
    opens: null,
    parent: null,
    subcategoryIds,
  };
}

/** A box for a breakdown row, split out of `parent`. */
function within(
  row: BreakdownRow,
  kind: FlowKind,
  parent: FlowNode['parent'],
  subcategoryIds: (Id | null)[],
): FlowNode {
  return {
    ...node(`sub:${String(row.id)}`, row.name, kind, row.amount, subcategoryIds, row.check),
    parent,
  };
}

function subcategoriesOf(tree: readonly CategoryTree[], categoryId: Id): Id[] {
  return (
    tree.find(({ category }) => category.id === categoryId)?.subcategories.map((s) => s.id) ?? []
  );
}

export interface SankeyBox {
  /** Top of the space the box and its label get. */
  slot: number;
  /** Top of the box itself, centered in its slot. */
  y: number;
  height: number;
  /** Where its band meets the trunk. */
  trunkY: number;
}

export interface SankeyLayout {
  height: number;
  trunk: { y: number; height: number };
  left: SankeyBox[];
  right: SankeyBox[];
}

/**
 * Vertical positions for a two-sided flow through one trunk: boxes sized by value (the trunk is
 * `valueHeight` tall), each given at least `minSlot` so its label fits, with `gap` between.
 * Each box's band meets its own piece of the trunk, in order.
 */
export function sankeyLayout(
  left: readonly number[],
  right: readonly number[],
  { valueHeight, minSlot, gap }: { valueHeight: number; minSlot: number; gap: number },
): SankeyLayout {
  const total = Math.max(
    right.reduce((a, b) => a + b, 0),
    left.reduce((a, b) => a + b, 0),
  );
  const scale = total > 0 ? valueHeight / total : 0;
  const column = (values: readonly number[]) => {
    let top = 0;
    let trunkOffset = 0;
    const boxes = values.map((value) => {
      const height = value * scale;
      const slotHeight = Math.max(height, minSlot);
      const box = { slot: top, y: top + (slotHeight - height) / 2, height, trunkOffset };
      top += slotHeight + gap;
      trunkOffset += height;
      return box;
    });
    return { boxes, height: Math.max(top - gap, 0) };
  };
  const l = column(left);
  const r = column(right);
  const height = Math.max(l.height, r.height, valueHeight);
  const trunkY = (height - valueHeight) / 2;
  // Each side is centered on the trunk.
  const place = (side: ReturnType<typeof column>): SankeyBox[] => {
    const shift = (height - side.height) / 2;
    return side.boxes.map(({ slot, y, height: h, trunkOffset }) => ({
      slot: slot + shift,
      y: y + shift,
      height: h,
      trunkY: trunkY + trunkOffset,
    }));
  };
  return { height, trunk: { y: trunkY, height: valueHeight }, left: place(l), right: place(r) };
}
