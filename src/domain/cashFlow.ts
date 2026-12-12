import { categoryBreakdown, subcategoryBreakdown } from './breakdown';
import type { CategoryTree } from './categories';
import type { Id, Transaction } from './model';
import { minor, negate, type Minor } from './money';

export type FlowKind = 'income' | 'fromSavings' | 'spending' | 'saving' | 'leftOver' | 'check';

/** A box in the cash flow diagram. */
export interface FlowNode {
  key: string;
  label: string;
  kind: FlowKind;
  /** Positive: a negative amount moves the box to the other side, as `check`. */
  amount: Minor;
  /** Something to look at: uncategorized money in, or transfers that don't net to zero. */
  check: boolean;
  /** The category, for a whole category that can be split into sub-categories. */
  categoryId: Id | null;
  /** For a sub-category split out of a category: that category. */
  parent: { id: Id; name: string } | null;
  /** The transactions behind it, as sub-categories (null: uncategorized). Empty for computed boxes. */
  subcategoryIds: (Id | null)[];
}

export interface CashFlow {
  /**
   * Money in: income sources, then negative spending to check (such as an uncategorized
   * deposit), then "From savings" when more went out than came in.
   */
  left: FlowNode[];
  /** Money out: spending (largest first), savings, then what was left. */
  right: FlowNode[];
  income: Minor;
  spent: Minor;
  saved: Minor;
  /** (income - spending) / income; null with no income. */
  savingRate: number | null;
}

type Flow = Pick<Transaction, 'amount' | 'subcategoryId'>;

/**
 * Where the money came from and went. Income is money in under income categories; spending is
 * the same as the spending report (decision 0016: refunds counted against their category, and
 * uncategorized and transfers netted in full, flagged to check); savings is money out under
 * saving categories. A Sankey can't draw a negative flow, so negative spending is shown on the
 * money-in side. Past `maxCategories` the smallest spending categories fold into "Other" (never
 * the ones to check); `expanded` categories show their sub-categories instead.
 */
export function cashFlow(
  transactions: readonly Flow[],
  tree: readonly CategoryTree[],
  { maxCategories = 7, expanded = [] }: { maxCategories?: number; expanded?: readonly Id[] } = {},
): CashFlow {
  const kindOf = new Map<Id, CategoryTree>();
  for (const group of tree) for (const sub of group.subcategories) kindOf.set(sub.id, group);

  // Income, by sub-category, in the order of the category list.
  const incomeBySub = new Map<Id, number>();
  let savedCents = 0;
  for (const t of transactions) {
    if (t.subcategoryId === null) continue;
    const kind = kindOf.get(t.subcategoryId)?.category.kind;
    if (kind === 'income') {
      incomeBySub.set(t.subcategoryId, (incomeBySub.get(t.subcategoryId) ?? 0) + t.amount);
    } else if (kind === 'saving') {
      savedCents -= t.amount;
    }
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

  const spending = categoryBreakdown(transactions, tree);
  const right: FlowNode[] = [];
  const checks: FlowNode[] = [];
  // Money out goes on the right; negative spending goes on the left, to check.
  const place = (n: FlowNode) => {
    if (n.amount > 0) right.push(n);
    else checks.push({ ...n, kind: 'check', amount: negate(n.amount), check: true });
  };
  const ordinary = spending.rows.filter((row) => !row.check && row.amount > 0);
  const folded = new Set(ordinary.slice(maxCategories));
  for (const row of spending.rows) {
    if (folded.has(row)) continue;
    const id = row.id;
    if (id === null) {
      place(node('uncategorized', row.name, 'spending', row.amount, [null], row.check));
    } else if (expanded.includes(id)) {
      for (const sub of subcategoryBreakdown(transactions, tree, id).rows) {
        place({
          ...node(`sub:${String(sub.id)}`, sub.name, 'spending', sub.amount, [sub.id], sub.check),
          parent: { id, name: row.name },
        });
      }
    } else {
      place({
        ...node(
          `cat:${id}`,
          row.name,
          'spending',
          row.amount,
          subcategoriesOf(tree, id),
          row.check,
        ),
        categoryId: id,
      });
    }
  }
  if (folded.size > 0) {
    const rows = [...folded];
    right.push(
      node(
        'other',
        'Other',
        'spending',
        rows.reduce((sum, row) => sum + row.amount, 0),
        rows.flatMap((row) => (row.id === null ? [null] : subcategoriesOf(tree, row.id))),
      ),
    );
  }
  if (savedCents > 0) {
    const savingSubs = tree
      .filter(({ category }) => category.kind === 'saving')
      .flatMap(({ subcategories }) => subcategories.map((s) => s.id));
    right.push(node('saved', 'Savings', 'saving', savedCents, savingSubs));
  }

  const income = left.reduce((sum, n) => sum + n.amount, 0);
  left.push(...checks.sort((a, b) => b.amount - a.amount));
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
    spent: spending.total,
    saved: minor(Math.max(savedCents, 0)),
    savingRate: income > 0 ? (income - spending.total) / income : null,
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
    check,
    categoryId: null,
    parent: null,
    subcategoryIds,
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
