import { categoryBreakdown, subcategoryBreakdown, type BreakdownRow } from './breakdown';
import type { CategoryTree } from './categories';
import type { Id, Transaction } from './model';
import { minor, negate, type Minor } from './money';

export type FlowKind = 'income' | 'deficit' | 'tax' | 'spending' | 'saving' | 'leftOver';

/** Savings, which splits open into its sub-categories. */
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
  /** The key to add to `open` to split it into its sub-categories; null if it doesn't split. */
  opens: string | null;
  /** For a sub-category split out of a box: that box. */
  parent: { key: string; name: string } | null;
  /** The transactions behind it, as sub-categories (null: uncategorized). Empty for computed boxes. */
  subcategoryIds: (Id | null)[];
}

export interface CashFlow {
  /**
   * Money in: income sources, then money out that came out negative (a tax refund, or more
   * uncategorized money in than out), then "Deficit" when more went out than came in.
   */
  left: FlowNode[];
  /** Money out: Taxes, Savings and Expenses, then what was left. */
  right: FlowNode[];
  /** What Expenses is made of, by category, largest first: a third column. */
  expenses: FlowNode[];
  income: Minor;
  /** Net: negative when refunds outweigh payments. */
  taxes: Minor;
  /** Expenses, netted, uncategorized and transfers included; taxes left out. */
  spent: Minor;
  saved: Minor;
  /** (income - taxes - spent) / income; null with no income. */
  savingRate: number | null;
}

type Flow = Pick<Transaction, 'amount' | 'subcategoryId'>;

/**
 * Where the money came from and went. Money in is income, by sub-category. Money out is
 * Taxes (the built-in Taxes sub-category), Savings (saving categories, splitting open into
 * sub-categories via `open`) and Expenses, which flows on into its categories: expense and
 * transfer categories and uncategorized, counted in full as in the spending report (decision
 * 0016). A category in `open` shows its sub-categories instead. A Sankey can't draw a negative
 * flow, so negative money out goes on the money-in side. Every category gets its own box: the
 * chart grows downward and scrolls.
 */
export function cashFlow(
  transactions: readonly Flow[],
  tree: readonly CategoryTree[],
  { open = [] }: { open?: readonly string[] } = {},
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

  // Negative money out goes on the money-in side.
  const negatives: FlowNode[] = [];
  const flip = (n: FlowNode): FlowNode => ({ ...n, amount: negate(n.amount), negative: true });

  // And negative income on the money-out side: Equity in a month ESPP took more from pay
  // than shares sold for (decision 0029).
  const right: FlowNode[] = [];
  for (const group of tree) {
    if (group.category.kind !== 'income') continue;
    for (const sub of group.subcategories) {
      const cents = incomeBySub.get(sub.id) ?? 0;
      if (cents < 0) right.push(flip(node(`in:${sub.id}`, sub.name, 'income', cents, [sub.id])));
    }
  }
  const taxes = node('taxes', 'Taxes', 'tax', taxCents, [...taxIds]);
  if (taxCents > 0) right.push(taxes);
  else if (taxCents < 0) negatives.push(flip(taxes));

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
        opens: SAVINGS,
      });
    }
  }

  // Expenses, by category, largest first.
  const spending = categoryBreakdown(transactions, spendTree);
  const transactionsOf = (row: BreakdownRow) =>
    row.id === null ? [null] : subcategoriesOf(spendTree, row.id);
  const categories: FlowNode[] = [];
  const out = spending.rows.filter((row) => row.amount > 0);
  for (const row of spending.rows) {
    if (row.amount < 0) negatives.push(flip(categoryNode(row, transactionsOf(row))));
  }
  for (const row of out) {
    const key = `cat:${String(row.id)}`;
    if (row.id !== null && isOpen(key)) {
      for (const sub of subcategoryBreakdown(transactions, spendTree, row.id).rows) {
        const box = within(sub, 'spending', { key, name: row.name }, [sub.id]);
        if (sub.amount > 0) categories.push(box);
        else if (sub.amount < 0) negatives.push(flip(box));
      }
    } else {
      categories.push(categoryNode(row, transactionsOf(row)));
    }
  }
  const expensesCents = categories.reduce((sum, n) => sum + n.amount, 0);
  if (expensesCents > 0) {
    right.push(
      node('expenses', 'Expenses', 'spending', expensesCents, out.flatMap(transactionsOf)),
    );
  }

  left.push(...negatives.sort((a, b) => b.amount - a.amount));
  const moneyIn = left.reduce((sum, n) => sum + n.amount, 0);
  const moneyOut = right.reduce((sum, n) => sum + n.amount, 0);
  if (moneyIn > moneyOut) right.push(node('left', 'Left over', 'leftOver', moneyIn - moneyOut, []));
  if (moneyOut > moneyIn) {
    left.push(node('deficit', 'Deficit', 'deficit', moneyOut - moneyIn, []));
  }

  return {
    left,
    right,
    expenses: categories,
    income: minor(income),
    taxes: minor(taxCents),
    spent: spending.total,
    saved: minor(Math.max(savedCents, 0)),
    savingRate: income > 0 ? (income - taxCents - spending.total) / income : null,
  };
}

/** A whole category (or uncategorized) in the Expenses column. */
function categoryNode(row: BreakdownRow, subcategoryIds: (Id | null)[]): FlowNode {
  const key = row.id === null ? 'uncategorized' : `cat:${row.id}`;
  return {
    ...node(key, row.name, 'spending', row.amount, subcategoryIds),
    opens: row.id === null ? null : key,
  };
}

function node(
  key: string,
  label: string,
  kind: FlowKind,
  cents: number,
  subcategoryIds: (Id | null)[],
): FlowNode {
  return {
    key,
    label,
    kind,
    amount: minor(cents),
    negative: false,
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
    ...node(`sub:${String(row.id)}`, row.name, kind, row.amount, subcategoryIds),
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
  /** Where its band meets the trunk (or, in a branch, the box it branches from). */
  trunkY: number;
}

export interface SankeyLayout {
  height: number;
  trunk: { y: number; height: number };
  left: SankeyBox[];
  right: SankeyBox[];
  /** A third column, fed by one box on the right. Empty without a branch. */
  branch: SankeyBox[];
}

/**
 * Vertical positions for a two-sided flow through one trunk: boxes sized by value (the trunk is
 * `valueHeight` tall), each given at least `minSlot` so its label fits, with `gap` between.
 * Each box's band meets its own piece of the trunk, in order. A `branch` splits one box on the
 * right into a third column of its own, centered on that box where there's room.
 */
export function sankeyLayout(
  left: readonly number[],
  right: readonly number[],
  {
    valueHeight,
    minSlot,
    rightMinSlot = minSlot,
    gap,
    branch,
  }: {
    valueHeight: number;
    minSlot: number;
    /** The middle column's, when its labels are taller. */
    rightMinSlot?: number;
    gap: number;
    branch?: { from: number; values: readonly number[] };
  },
): SankeyLayout {
  const total = Math.max(
    right.reduce((a, b) => a + b, 0),
    left.reduce((a, b) => a + b, 0),
  );
  const scale = total > 0 ? valueHeight / total : 0;
  const column = (values: readonly number[], least = minSlot) => {
    let top = 0;
    let trunkOffset = 0;
    const boxes = values.map((value) => {
      const height = value * scale;
      const slotHeight = Math.max(height, least);
      const box = { slot: top, y: top + (slotHeight - height) / 2, height, trunkOffset };
      top += slotHeight + gap;
      trunkOffset += height;
      return box;
    });
    return { boxes, height: Math.max(top - gap, 0) };
  };
  const l = column(left);
  const r = column(right, rightMinSlot);
  const mainHeight = Math.max(l.height, r.height, valueHeight);
  const trunkY = (mainHeight - valueHeight) / 2;
  // Each side is centered on the trunk.
  const place = (side: ReturnType<typeof column>): SankeyBox[] => {
    const shift = (mainHeight - side.height) / 2;
    return side.boxes.map(({ slot, y, height: h, trunkOffset }) => ({
      slot: slot + shift,
      y: y + shift,
      height: h,
      trunkY: trunkY + trunkOffset,
    }));
  };
  const layout: SankeyLayout = {
    height: mainHeight,
    trunk: { y: trunkY, height: valueHeight },
    left: place(l),
    right: place(r),
    branch: [],
  };
  const parent = branch && layout.right[branch.from];
  if (!branch || !parent) return layout;

  const b = column(branch.values);
  const top = parent.y + parent.height / 2 - b.height / 2;
  // A branch taller than the space above its box moves everything else down.
  const down = Math.max(-top, 0);
  const move = (box: SankeyBox): SankeyBox => ({
    ...box,
    slot: box.slot + down,
    y: box.y + down,
    trunkY: box.trunkY + down,
  });
  const branchTop = top + down;
  return {
    height: Math.max(mainHeight + down, branchTop + b.height),
    trunk: { y: trunkY + down, height: valueHeight },
    left: layout.left.map(move),
    right: layout.right.map(move),
    branch: b.boxes.map(({ slot, y, height, trunkOffset }) => ({
      slot: slot + branchTop,
      y: y + branchTop,
      height,
      trunkY: parent.y + down + trunkOffset,
    })),
  };
}
