import { useState } from 'react';
import type { CsvLayout } from '../domain/model';
import { formatMoney, type CurrencyCode } from '../domain/money';
import type { UnknownColumns } from '../import/formats';
import { layoutKey, readWithLayout } from '../import/layout';
import { formatDate } from './format';

const MAX_COLUMNS = 100;

type AmountChoice = 'negative' | 'positive' | 'two';

/**
 * "Which column is which?" for a file from a bank Monarchy doesn't know, filled in with a
 * guess, with its first transactions read that way to check before using it. The columns are
 * kept for that bank's later files (decision 0023).
 */
export function ColumnsCard({
  fileName,
  columns,
  currency,
  onUse,
}: {
  fileName: string;
  columns: UnknownColumns;
  currency: CurrencyCode;
  /** Reads the file with these columns. Resolves to an error to show, or null. */
  onUse: (layout: CsvLayout) => Promise<string | null>;
}) {
  const [layout, setLayout] = useState<CsvLayout>(columns.guess);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { rows } = columns;
  // A row of a million commas would mean a million options in each list (audit F5).
  const width = Math.min(MAX_COLUMNS, Math.max(...rows.map((row) => row.length)));
  const sample = rows[layout.hasHeader ? 1 : 0] ?? [];
  const columnName = (i: number) => {
    const value = (sample[i] ?? '').trim();
    const name = layout.hasHeader ? (rows[0]?.[i] ?? '').trim() : `Column ${String(i + 1)}`;
    return value ? `${name}: ${value}` : name;
  };
  const read = readWithLayout(rows.slice(0, layout.hasHeader ? 3 : 2), layout, currency);
  const money = layout.amount;
  const amounts: AmountChoice = money.kind === 'two' ? 'two' : money.moneyOut;
  const set = (change: Partial<CsvLayout>) => {
    setLayout({ ...layout, ...change });
    setError(null);
  };

  const select = (label: string, value: number, onPick: (column: number) => void) => (
    <label className="field">
      <span className="muted small">{label}</span>
      <select
        value={value}
        onChange={(e) => {
          onPick(Number(e.currentTarget.value));
        }}
      >
        {Array.from({ length: width }, (_, i) => (
          <option key={i} value={i}>
            {columnName(i)}
          </option>
        ))}
      </select>
    </label>
  );

  async function use() {
    setBusy(true);
    const problem = await onUse({ ...layout, name: layout.name.trim() });
    setError(problem);
    setBusy(false);
  }

  return (
    <div className="card" role="group" aria-label={`Columns of ${fileName}`}>
      <strong className="file-name">{fileName}</strong>
      <p>Which column is which?</p>
      <label className="field">
        <span className="muted small">Account name</span>
        <input
          value={layout.name}
          placeholder="Like Citi card"
          autoComplete="off"
          onChange={(e) => {
            set({ name: e.currentTarget.value });
          }}
        />
      </label>
      <label className="field">
        <span className="muted small">First row</span>
        <select
          value={layout.hasHeader ? 'names' : 'transaction'}
          onChange={(e) => {
            const hasHeader = e.currentTarget.value === 'names';
            set({ hasHeader, key: layoutKey(rows, hasHeader) });
          }}
        >
          <option value="names">Column names</option>
          <option value="transaction">A transaction</option>
        </select>
      </label>
      {select('Date', layout.date, (date) => {
        set({ date });
      })}
      {select('Description', layout.description, (description) => {
        set({ description });
      })}
      <label className="field">
        <span className="muted small">Amounts</span>
        <select
          value={amounts}
          onChange={(e) => {
            const value = e.currentTarget.value;
            const column = money.kind === 'one' ? money.column : money.out;
            set({
              amount:
                value === 'two'
                  ? { kind: 'two', out: column, in: Math.min(column + 1, width - 1) }
                  : {
                      kind: 'one',
                      column,
                      moneyOut: value === 'positive' ? 'positive' : 'negative',
                    },
            });
          }}
        >
          <option value="negative">Money out is negative</option>
          <option value="positive">Money out is positive</option>
          <option value="two">Money out and in are separate</option>
        </select>
      </label>
      {money.kind === 'one' ? (
        select('Amount', money.column, (column) => {
          set({ amount: { ...money, column } });
        })
      ) : (
        <>
          {select('Money out', money.out, (out) => {
            set({ amount: { ...money, out } });
          })}
          {select('Money in', money.in, (into) => {
            set({ amount: { ...money, in: into } });
          })}
        </>
      )}

      {read.ok ? (
        <ul className="plain-list" aria-label="Read this way">
          {read.rows.map((row) => (
            <li key={row.line} className="small">
              {formatDate(row.date)} · {row.description} · {formatMoney(row.amount, currency)}
            </li>
          ))}
        </ul>
      ) : (
        <p className="form-error">{read.error}</p>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <button
        type="button"
        disabled={busy || !read.ok || layout.name.trim() === ''}
        onClick={() => {
          void use();
        }}
      >
        Use these columns
      </button>
    </div>
  );
}
