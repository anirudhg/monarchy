import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { sankeyLayout, type CashFlow, type FlowNode } from '../domain/cashFlow';
import type { Id } from '../domain/model';
import { formatMoney, negate, type CurrencyCode } from '../domain/money';

// Drawn in a 358-wide box that scales to the screen: labels left of the money-in boxes and
// right of the money-out boxes, with one trunk in between.
const WIDTH = 358;
const BOX = 8;
const LEFT_BOX_X = 92;
const TRUNK_X = LEFT_BOX_X + BOX + 34;
const RIGHT_BOX_X = TRUNK_X + BOX + 56;
const VALUE_HEIGHT = 220;
const MIN_SLOT = 36;
const GAP = 6;

/**
 * Where the money came from and went, as a Sankey sized for a phone: money in on the left,
 * money out on the right, joined through one trunk. Tap a box to highlight its flow and see
 * its transactions, or to split a group into its categories or a category into sub-categories.
 */
export function CashFlowChart({
  flow,
  currency,
  onShowTransactions,
  onSplit,
}: {
  flow: CashFlow;
  currency: CurrencyCode;
  onShowTransactions: (subcategoryIds: readonly (Id | null)[]) => void;
  /** Splits a box open (true), or puts it back together (false), by its `opens` key. */
  onSplit: (key: string, open: boolean) => void;
}) {
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const layout = sankeyLayout(
    flow.left.map((n) => n.amount),
    flow.right.map((n) => n.amount),
    { valueHeight: VALUE_HEIGHT, minSlot: MIN_SLOT, gap: GAP },
  );
  const total = flow.right.reduce((sum, n) => sum + n.amount, 0);
  const all = [...flow.left, ...flow.right];
  const selected = all.find((n) => n.key === selectedKey) ?? null;
  // Money out shown on the money-in side is negative, and says so.
  const signed = (n: FlowNode) => (n.negative ? negate(n.amount) : n.amount);
  const money = (n: FlowNode) => formatMoney(signed(n), currency, { whole: true });
  const share = (n: FlowNode) => {
    const percent = Math.round((n.amount / total) * 100);
    return percent < 1 ? '<1%' : `${String(percent)}%`;
  };
  const describe = (n: FlowNode) =>
    `${n.parent ? `${n.parent.name}: ` : ''}${n.label}, ${money(n)}, ${share(n)}${
      n.check ? ', check this' : ''
    }`;
  const toggle = (n: FlowNode) => {
    setSelectedKey(n.key === selectedKey ? null : n.key);
  };
  const keyToggle = (event: KeyboardEvent, n: FlowNode) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      toggle(n);
    }
  };
  const bandClass = (n: FlowNode) =>
    `flow-band flow-${n.kind}${selected === null ? '' : selected.key === n.key ? ' picked' : ' dim'}`;
  // The details sit under the chart: bring them into view when a box is tapped.
  const detail = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (selectedKey !== null)
      detail.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [selectedKey]);

  return (
    <>
      <svg
        className="cash-flow"
        viewBox={`0 0 ${String(WIDTH)} ${String(layout.height)}`}
        role="group"
        aria-label="Cash flow"
      >
        <rect
          className="flow-trunk"
          x={TRUNK_X}
          y={layout.trunk.y}
          width={BOX}
          height={layout.trunk.height}
          rx={2}
        />
        {flow.left.map((n, i) => {
          const box = layout.left[i];
          if (!box) return null;
          return (
            <g key={n.key}>
              <path
                className={bandClass(n)}
                d={band(LEFT_BOX_X + BOX, box.y, TRUNK_X, box.trunkY, box.height)}
              />
              <g
                role="button"
                tabIndex={0}
                aria-label={describe(n)}
                aria-pressed={selectedKey === n.key}
                className="flow-node"
                onClick={() => {
                  toggle(n);
                }}
                onKeyDown={(event) => {
                  keyToggle(event, n);
                }}
              >
                <rect
                  className="flow-hit"
                  x={0}
                  y={box.slot}
                  width={LEFT_BOX_X + BOX}
                  height={Math.max(box.height, MIN_SLOT)}
                />
                <rect
                  className={`flow-box flow-${n.kind}`}
                  x={LEFT_BOX_X}
                  y={box.y}
                  width={BOX}
                  height={Math.max(box.height, 2)}
                />
                <Label x={LEFT_BOX_X - 6} anchor="end" y={box.y + box.height / 2} node={n}>
                  {money(n)}
                </Label>
              </g>
            </g>
          );
        })}
        {flow.right.map((n, i) => {
          const box = layout.right[i];
          if (!box) return null;
          return (
            <g key={n.key}>
              <path
                className={bandClass(n)}
                d={band(TRUNK_X + BOX, box.trunkY, RIGHT_BOX_X, box.y, box.height)}
              />
              <g
                role="button"
                tabIndex={0}
                aria-label={describe(n)}
                aria-pressed={selectedKey === n.key}
                className="flow-node"
                onClick={() => {
                  toggle(n);
                }}
                onKeyDown={(event) => {
                  keyToggle(event, n);
                }}
              >
                <rect
                  className="flow-hit"
                  x={RIGHT_BOX_X}
                  y={box.slot}
                  width={WIDTH - RIGHT_BOX_X}
                  height={Math.max(box.height, MIN_SLOT)}
                />
                <rect
                  className={`flow-box flow-${n.kind}`}
                  x={RIGHT_BOX_X}
                  y={box.y}
                  width={BOX}
                  height={Math.max(box.height, 2)}
                />
                <Label x={RIGHT_BOX_X + BOX + 6} anchor="start" y={box.y + box.height / 2} node={n}>
                  {`${money(n)} · ${share(n)}`}
                </Label>
              </g>
            </g>
          );
        })}
      </svg>

      {selected && (
        <div ref={detail} className="card flow-detail" role="region" aria-label="Selected">
          <p>
            <strong>
              {selected.parent ? `${selected.parent.name} › ` : ''}
              {selected.label}
            </strong>
            <br />
            <span className="muted">
              {formatMoney(signed(selected), currency)} · {share(selected)} of money{' '}
              {flow.left.includes(selected) ? 'in' : 'out'}
            </span>
          </p>
          {selected.check && (
            <p className="check-note">
              ⚠{' '}
              {selected.kind === 'check'
                ? 'More came in than went out here. Filing these transactions fixes it.'
                : 'Transfers net to zero when both accounts are imported. Check for a missing account or a payment filed under the wrong category.'}
            </p>
          )}
          {selected.subcategoryIds.length > 0 && (
            <button
              type="button"
              onClick={() => {
                onShowTransactions(selected.subcategoryIds);
              }}
            >
              See transactions
            </button>
          )}
          {selected.opens !== null && (
            <button
              type="button"
              className="secondary"
              onClick={() => {
                if (selected.opens !== null) onSplit(selected.opens.key, true);
              }}
            >
              Split into {selected.opens.into}
            </button>
          )}
          {selected.parent !== null && (
            <button
              type="button"
              className="secondary"
              onClick={() => {
                if (selected.parent !== null) onSplit(selected.parent.key, false);
                setSelectedKey(null);
              }}
            >
              Put {selected.parent.name} back together
            </button>
          )}
        </div>
      )}
    </>
  );
}

/** A box's name, and under it its amount. */
function Label({
  x,
  y,
  anchor,
  node,
  children,
}: {
  x: number;
  y: number;
  anchor: 'start' | 'end';
  node: FlowNode;
  children: string;
}) {
  return (
    <text x={x} y={y} textAnchor={anchor} className="flow-label">
      <tspan x={x} dy="-0.2em" className={node.check ? 'check-note' : undefined}>
        {node.check ? '⚠ ' : ''}
        {shorten(node.label, anchor === 'end' ? 13 : 20)}
      </tspan>
      <tspan x={x} dy="1.15em" className="flow-amount">
        {children}
      </tspan>
    </text>
  );
}

function shorten(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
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
