import { useEffect, useRef, type KeyboardEvent } from 'react';
import { formatMoney, minor, type CurrencyCode, type Minor } from '../domain/money';
import { axisTicks, type Trend, type TrendMonth } from '../domain/trend';
import { formatMonth } from './format';

// Drawn in a 358-wide box that scales to the screen: amounts on the left, then a column per
// month, January to December, with its initial under it, and room at the right to name the
// average line.
const WIDTH = 358;
const PLOT_X = 38;
const PLOT_END = WIDTH - 28;
const PLOT_TOP = 24;
const PLOT_HEIGHT = 140;
const BASELINE = PLOT_TOP + PLOT_HEIGHT;
const HEIGHT = BASELINE + 22;
const SLOT = (PLOT_END - PLOT_X) / 12;
const BAR = 18;
const RADIUS = 4;

const initial = new Intl.DateTimeFormat(undefined, { month: 'narrow', timeZone: 'UTC' });

/**
 * Spending month by month over a year: a bar per month from zero, and a dashed line at the
 * average. Tap a month to see what it came to and open its report.
 */
export function TrendChart({
  trend,
  currency,
  selected,
  onSelect,
  onOpen,
  today,
}: {
  trend: Trend;
  currency: CurrencyCode;
  /** "YYYY-MM", or null. */
  selected: string | null;
  onSelect: (month: string | null) => void;
  onOpen: (month: string) => void;
  today: string;
}) {
  const ticks = axisTicks(Math.max(...trend.months.map((m) => m.amount)));
  const top = ticks.at(-1) ?? 1;
  const y = (amount: number) => BASELINE - (Math.max(amount, 0) / top) * PLOT_HEIGHT;
  const money = (amount: Minor) => formatMoney(amount, currency, { whole: true });
  const picked = trend.months.find((m) => m.month === selected) ?? null;
  const thisMonth = today.slice(0, 7);
  const toggle = (m: TrendMonth) => {
    onSelect(m.month === selected ? null : m.month);
  };

  // The details sit under the chart: bring them into view when a month is tapped (as in
  // CashFlowChart, without scrollIntoView, which misplaces the tab bar on iOS).
  const detail = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const card = detail.current;
    if (selected === null || card === null) return;
    const bar = document.querySelector('.bottom-bar')?.getBoundingClientRect().height ?? 0;
    const hidden = card.getBoundingClientRect().bottom - (window.innerHeight - bar);
    if (hidden > 0) window.scrollBy({ top: hidden + 8, behavior: 'smooth' });
  }, [selected]);

  return (
    <>
      <svg
        className="trend"
        viewBox={`0 0 ${String(WIDTH)} ${String(HEIGHT)}`}
        role="group"
        aria-label="Spending by month"
      >
        {ticks.map((tick) => (
          <g key={tick}>
            <line
              className={tick === 0 ? 'trend-baseline' : 'trend-grid'}
              x1={PLOT_X}
              x2={PLOT_END}
              y1={y(tick)}
              y2={y(tick)}
            />
            <text className="trend-axis" x={PLOT_X - 6} y={y(tick)} dy="0.32em" textAnchor="end">
              {formatMoney(minor(tick), currency, { compact: true })}
            </text>
          </g>
        ))}
        {trend.months.map((m, i) => {
          const x = PLOT_X + i * SLOT;
          const barX = x + (SLOT - BAR) / 2;
          const height = BASELINE - y(m.amount);
          const ahead = m.month > thisMonth;
          return (
            <g
              key={m.month}
              role="button"
              tabIndex={0}
              aria-label={`${formatMonth(m.month)}, ${money(m.amount)}`}
              aria-pressed={m.month === selected}
              className={`trend-month${selected === null || m.month === selected ? '' : ' dim'}`}
              onClick={() => {
                toggle(m);
              }}
              onKeyDown={(event: KeyboardEvent) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  toggle(m);
                }
              }}
            >
              <rect className="trend-hit" x={x} y={0} width={SLOT} height={HEIGHT} />
              {height > 0 && <path className="trend-bar" d={column(barX, BASELINE, height)} />}
              <text
                className={`trend-axis${ahead ? ' ahead' : ''}`}
                x={x + SLOT / 2}
                y={BASELINE + 15}
                textAnchor="middle"
              >
                {initial.format(new Date(`${m.month}-01T00:00:00Z`))}
              </text>
              {m.month === selected && (
                <text
                  className="trend-value halo"
                  x={Math.min(Math.max(x + SLOT / 2, PLOT_X + 24), PLOT_END - 24)}
                  y={y(m.amount) - 6}
                  textAnchor="middle"
                >
                  {money(m.amount)}
                </text>
              )}
            </g>
          );
        })}
        {trend.average !== null && trend.average > 0 && (
          <g className="trend-average" aria-hidden="true">
            <line x1={PLOT_X} x2={PLOT_END} y1={y(trend.average)} y2={y(trend.average)} />
            {/* The amount is above the chart, as "Per month". */}
            <text x={PLOT_END + 4} y={y(trend.average)} dy="0.32em">
              Avg
            </text>
          </g>
        )}
      </svg>

      {picked && (
        <div ref={detail} className="card flow-detail" role="region" aria-label="Selected">
          <p>
            <strong>{formatMonth(picked.month)}</strong>
            <br />
            <span className="muted">
              {formatMoney(picked.amount, currency)} spent
              {picked.month === thisMonth ? ' so far' : ''}
            </span>
          </p>
          <button
            type="button"
            onClick={() => {
              onOpen(picked.month);
            }}
          >
            Open {formatMonth(picked.month)}
          </button>
        </div>
      )}
    </>
  );
}

/** A column `h` tall standing on `baseline`, rounded at the top only. */
function column(x: number, baseline: number, h: number): string {
  const r = Math.min(RADIUS, h, BAR / 2);
  const top = baseline - h;
  return [
    `M${f(x)},${f(baseline)}`,
    `V${f(top + r)}`,
    `Q${f(x)},${f(top)} ${f(x + r)},${f(top)}`,
    `H${f(x + BAR - r)}`,
    `Q${f(x + BAR)},${f(top)} ${f(x + BAR)},${f(top + r)}`,
    `V${f(baseline)}`,
    'Z',
  ].join(' ');
}

const f = (n: number) => n.toFixed(1);
