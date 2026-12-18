import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import {
  sankeyLayout,
  SAVINGS,
  type CashFlow,
  type FlowNode,
  type SankeyBox,
} from '../domain/cashFlow';
import type { Id } from '../domain/model';
import { formatMoney, minor, negate, type CurrencyCode } from '../domain/money';

// Drawn in a 358-wide box that scales to the screen. Money in on the left, labeled to its left;
// one trunk; money out (Taxes, Savings, Expenses, Left over) in the middle, labeled to its
// right; and Expenses' categories in a third column, labeled at the right edge.
const WIDTH = 358;
const BOX = 8;
const LEFT_BOX_X = 80;
const TRUNK_X = LEFT_BOX_X + BOX + 26;
const MID_X = TRUNK_X + BOX + 34;
const BRANCH_X = 248;
const VALUE_HEIGHT = 220;
const MIN_SLOT = 36;
/** Money out's labels have a third line, its share, so its boxes get more room. */
const MID_MIN_SLOT = 50;
const GAP = 6;

/**
 * Where the money came from and went, as a Sankey sized for a phone: money in on the left,
 * money out in the middle, and Expenses flowing on into its categories on the right. Tap a box
 * to highlight its flow and list its transactions under the chart, or to split it into
 * sub-categories.
 */
export function CashFlowChart({
  flow,
  currency,
  transactions,
  onSplit,
}: {
  flow: CashFlow;
  currency: CurrencyCode;
  /** The transactions in a box's sub-categories, listed in its details. */
  transactions: (subcategoryIds: readonly (Id | null)[]) => ReactNode;
  /** Splits a box into its sub-categories (true), or puts it back together (false), by key. */
  onSplit: (key: string, open: boolean) => void;
}) {
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const expensesIndex = flow.right.findIndex((n) => n.key === 'expenses');
  const layout = sankeyLayout(
    flow.left.map((n) => n.amount),
    flow.right.map((n) => n.amount),
    {
      valueHeight: VALUE_HEIGHT,
      minSlot: MIN_SLOT,
      rightMinSlot: MID_MIN_SLOT,
      gap: GAP,
      ...(expensesIndex >= 0 && {
        branch: { from: expensesIndex, values: flow.expenses.map((n) => n.amount) },
      }),
    },
  );
  const total = flow.right.reduce((sum, n) => sum + n.amount, 0);
  // A category is a share of expenses, like the Spending report; the rest, of all money.
  const expenses = flow.expenses.reduce((sum, n) => sum + n.amount, 0);
  const base = (n: FlowNode) => (flow.expenses.includes(n) ? expenses : total);
  const all = [...flow.left, ...flow.right, ...flow.expenses];
  // Money out shown on the money-in side is negative, and says so.
  const signed = (n: FlowNode) => (n.negative ? negate(n.amount) : n.amount);
  const money = (n: FlowNode) => formatMoney(signed(n), currency, { whole: true });
  /** Its share of the money on its side; `at` is where it sits, if not itself. */
  const share = (n: FlowNode, at = n) => {
    const percent = Math.round((n.amount / base(at)) * 100);
    return percent < 1 ? '<1%' : `${String(percent)}%`;
  };
  // A box just split is picked as the boxes it split into, so they stand out.
  const parts = all.filter((n) => n.parent !== null && n.parent.key === selectedKey);
  const [firstPart] = parts;
  const partsTotal = parts.reduce((sum, n) => sum + signed(n), 0);
  const selected =
    all.find((n) => n.key === selectedKey) ??
    (firstPart?.parent
      ? {
          ...firstPart,
          key: firstPart.parent.key,
          label: firstPart.parent.name,
          amount: minor(Math.abs(partsTotal)),
          negative: partsTotal < 0,
          parent: null,
          subcategoryIds: parts.flatMap((n) => n.subcategoryIds),
        }
      : null);
  const isSplit = selected !== null && parts.length > 0;
  // Where the picked box sits: for a split one, where its parts do.
  const placed = (isSplit ? firstPart : undefined) ?? selected;
  const pickedShare =
    selected && placed
      ? `${share(selected, placed)} of ${
          flow.expenses.includes(placed)
            ? 'expenses'
            : flow.left.includes(placed)
              ? 'money in'
              : 'money out'
        }`
      : '';
  const describe = (n: FlowNode) =>
    `${n.parent ? `${n.parent.name}: ` : ''}${n.label}, ${money(n)}, ${share(n)}`;
  // While a box is picked, any tap on the chart puts it down. Savings splits as it's picked,
  // into what was saved, picked together.
  const tap = (n: FlowNode) => {
    if (selectedKey !== null) {
      setSelectedKey(null);
      return;
    }
    setSelectedKey(n.key);
    if (n.key === SAVINGS && n.opens !== null) onSplit(n.opens, true);
  };
  // Tapping Expenses highlights its categories too.
  const picked = (n: FlowNode) =>
    selected !== null &&
    (selected.key === n.key ||
      (selected.key === 'expenses' && flow.expenses.includes(n)) ||
      (isSplit && parts.includes(n)));
  const bandClass = (n: FlowNode) =>
    `flow-band flow-${n.kind}${selected === null ? '' : picked(n) ? ' picked' : ' dim'}`;

  // The details sit under the chart: bring them into view when a box is tapped. Not with
  // scrollIntoView, which iOS home-screen apps have misplaced the fixed tab bar after.
  const detail = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const card = detail.current;
    if (selectedKey === null || card === null) return;
    const bar = document.querySelector('.bottom-bar')?.getBoundingClientRect().height ?? 0;
    const box = card.getBoundingClientRect();
    // The details and their first few transactions, not the whole list.
    const hidden = Math.min(box.bottom, box.top + 240) - (window.innerHeight - bar);
    if (hidden > 0) window.scrollBy({ top: hidden + 8, behavior: 'smooth' });
  }, [selectedKey]);

  const branched = flow.expenses.length > 0;
  const box = (
    n: FlowNode,
    at: SankeyBox,
    x: number,
    hit: { x: number; width: number; least?: number },
    label: ReactNode,
  ) => (
    <g
      role="button"
      tabIndex={0}
      aria-label={describe(n)}
      aria-pressed={selectedKey === n.key}
      className={`flow-node${selected === null || picked(n) ? '' : ' dim'}`}
      onClick={(event) => {
        event.stopPropagation();
        tap(n);
      }}
      onKeyDown={(event: KeyboardEvent) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          tap(n);
        }
      }}
    >
      <rect
        className="flow-hit"
        x={hit.x}
        y={at.slot}
        width={hit.width}
        height={Math.max(at.height, hit.least ?? MIN_SLOT)}
      />
      <rect
        className={`flow-box flow-${n.kind}`}
        x={x}
        y={at.y}
        width={BOX}
        height={Math.max(at.height, 2)}
      />
      {label}
    </g>
  );

  return (
    <>
      <svg
        className="cash-flow"
        viewBox={`0 0 ${String(WIDTH)} ${String(layout.height)}`}
        role="group"
        aria-label="Cash flow"
        onClick={() => {
          setSelectedKey(null);
        }}
      >
        <rect
          className="flow-trunk"
          x={TRUNK_X}
          y={layout.trunk.y}
          width={BOX}
          height={layout.trunk.height}
          rx={2}
        />
        {flow.expenses.map((n, i) => {
          const at = layout.branch[i];
          if (!at) return null;
          return (
            <path
              key={n.key}
              className={bandClass(n)}
              d={band(MID_X + BOX, at.trunkY, BRANCH_X, at.y, at.height)}
            />
          );
        })}
        {flow.left.map((n, i) => {
          const at = layout.left[i];
          if (!at) return null;
          return (
            <g key={n.key}>
              <path
                className={bandClass(n)}
                d={band(LEFT_BOX_X + BOX, at.y, TRUNK_X, at.trunkY, at.height)}
              />
              {box(
                n,
                at,
                LEFT_BOX_X,
                { x: 0, width: LEFT_BOX_X + BOX },
                <Label
                  x={LEFT_BOX_X - 6}
                  anchor="end"
                  y={at.y + at.height / 2}
                  max={13}
                  name={n.label}
                >
                  {money(n)}
                </Label>,
              )}
            </g>
          );
        })}
        {flow.right.map((n, i) => {
          const at = layout.right[i];
          if (!at) return null;
          return (
            <g key={n.key}>
              <path
                className={bandClass(n)}
                d={band(TRUNK_X + BOX, at.trunkY, MID_X, at.y, at.height)}
              />
              {box(
                n,
                at,
                MID_X,
                { x: MID_X, width: (branched ? BRANCH_X : WIDTH) - MID_X, least: MID_MIN_SLOT },
                <Label
                  x={MID_X + BOX + 6}
                  anchor="start"
                  y={at.y + at.height / 2}
                  max={branched ? 11 : 20}
                  name={n.label}
                  halo={branched}
                  share={share(n)}
                >
                  {money(n)}
                </Label>,
              )}
            </g>
          );
        })}
        {flow.expenses.map((n, i) => {
          const at = layout.branch[i];
          if (!at) return null;
          return (
            <g key={n.key}>
              {box(
                n,
                at,
                BRANCH_X,
                { x: BRANCH_X, width: WIDTH - BRANCH_X },
                <Label
                  x={BRANCH_X + BOX + 6}
                  anchor="start"
                  y={at.y + at.height / 2}
                  max={14}
                  name={n.label}
                >
                  {`${money(n)} · ${share(n)}`}
                </Label>,
              )}
            </g>
          );
        })}
      </svg>

      {selected && (
        <div ref={detail} role="region" aria-label="Selected">
          {/* The box, with its own action on the right of its title, as iOS section headers do. */}
          <div className="card flow-detail">
            <p>
              <strong>
                {selected.parent ? `${selected.parent.name} › ` : ''}
                {selected.label}
              </strong>
              <br />
              <span className="muted">
                {formatMoney(signed(selected), currency)} · {pickedShare}
              </span>
            </p>
            {selected.opens !== null && (
              <button
                type="button"
                className="link-button flow-action"
                onClick={() => {
                  if (selected.opens !== null) onSplit(selected.opens, true);
                }}
              >
                Split
              </button>
            )}
            {(selected.parent !== null || isSplit) && (
              <button
                type="button"
                className="link-button flow-action"
                onClick={() => {
                  onSplit(selected.parent?.key ?? selected.key, false);
                  setSelectedKey(null);
                }}
              >
                Combine
              </button>
            )}
          </div>
          {selected.subcategoryIds.length > 0 && (
            // A fresh list for each box, starting from its first page.
            <div key={selected.key}>{transactions(selected.subcategoryIds)}</div>
          )}
        </div>
      )}
    </>
  );
}

/**
 * A box's name (cut to `max` letters), and under it its amount; with `share`, that under the
 * amount, so the label stays narrow.
 */
function Label({
  x,
  y,
  anchor,
  max,
  name,
  halo = false,
  share,
  children,
}: {
  x: number;
  y: number;
  anchor: 'start' | 'end';
  max: number;
  name: string;
  /** Outlined in the background color, to read over bands. */
  halo?: boolean;
  share?: string | undefined;
  children: string;
}) {
  return (
    <text x={x} y={y} textAnchor={anchor} className={halo ? 'flow-label halo' : 'flow-label'}>
      {/* Centered on the box: two lines start a little above it, three a line higher. */}
      <tspan x={x} dy={share === undefined ? '-0.2em' : '-0.75em'}>
        {name.length > max ? `${name.slice(0, max - 1)}…` : name}
      </tspan>
      <tspan x={x} dy="1.15em" className="flow-amount">
        {children}
      </tspan>
      {share !== undefined && (
        <tspan x={x} dy="1.15em" className="flow-amount">
          {share}
        </tspan>
      )}
    </text>
  );
}

/** A band of thickness `h` from (x0, y0) to (x1, y1), curving halfway. */
function band(x0: number, y0: number, x1: number, y1: number, h: number): string {
  const mid = (x0 + x1) / 2;
  return [
    `M${f(x0)},${f(y0)}`,
    `C${f(mid)},${f(y0)} ${f(mid)},${f(y1)} ${f(x1)},${f(y1)}`,
    `L${f(x1)},${f(y1 + h)}`,
    `C${f(mid)},${f(y1 + h)} ${f(mid)},${f(y0 + h)} ${f(x0)},${f(y0 + h)}`,
    'Z',
  ].join(' ');
}

const f = (n: number) => n.toFixed(1);
