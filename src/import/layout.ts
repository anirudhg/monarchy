import type { CsvLayout, IsoDate } from '../domain/model';
import {
  abs,
  minor,
  negate,
  parseAmount,
  ZERO,
  type CurrencyCode,
  type Minor,
} from '../domain/money';
import { parseBankDate } from './dates';

export type { CsvLayout };

/** One row read the layout's way: money out negative. */
export interface LayoutRow {
  /** 1-based line in the file. */
  line: number;
  date: IsoDate;
  amount: Minor;
  description: string;
}

const normalize = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ');

export function layoutKey(rows: readonly (readonly string[])[], hasHeader: boolean): string {
  const first = rows[0] ?? [];
  return hasHeader ? `names:${first.map(normalize).join('|')}` : `columns:${String(first.length)}`;
}

const isBlank = (row: readonly string[]) => row.every((cell) => cell.trim() === '');
const isDate = (cell: string) => parseBankDate(cell) !== null;
const isAmount = (cell: string) => parseAmount(cell, 'USD').ok;

const OUT_NAMES = /withdraw|debit|money out|paid out|spent|charge/;
const IN_NAMES = /deposit|credit|money in|paid in|received/;
const DESCRIPTION_NAMES = /desc|payee|merchant|name|memo|detail|narrative/;
const NOT_AMOUNT_NAMES = /balance|check|number|ref|id\b/;

/**
 * A best guess at a file's layout, shown for checking before it's used: the date is the first
 * column of dates, the amount the column of numbers (or a money out and a money in column, by
 * name), and the description the column named like one, or with the longest text. Null for a
 * file that isn't a statement: no column of dates, or none of amounts.
 */
export function guessLayout(rows: readonly (readonly string[])[]): CsvLayout | null {
  const first = rows[0] ?? [];
  const hasHeader = !first.some((cell) => cell.trim() !== '' && (isDate(cell) || isAmount(cell)));
  const names = hasHeader ? first.map(normalize) : first.map(() => '');
  const body = rows.slice(hasHeader ? 1 : 0, 31).filter((row) => !isBlank(row));
  const columns = first.map((_, i) => body.map((row) => (row[i] ?? '').trim()));
  const filled = (cells: string[]) => cells.filter((cell) => cell !== '');

  const date = columns.findIndex(
    (cells) => filled(cells).length > 0 && filled(cells).every(isDate),
  );
  const numeric = columns
    .map((cells, i) => ({ i, cells }))
    .filter(
      ({ i, cells }) =>
        i !== date &&
        filled(cells).length > 0 &&
        filled(cells).every(isAmount) &&
        !NOT_AMOUNT_NAMES.test(names[i] ?? ''),
    )
    .map(({ i }) => i);
  // Not a statement: no dates, or no amounts.
  if (date < 0 || numeric.length === 0) return null;

  const out = numeric.find((i) => OUT_NAMES.test(names[i] ?? ''));
  const into = numeric.find((i) => IN_NAMES.test(names[i] ?? ''));
  let amount: CsvLayout['amount'];
  if (out !== undefined && into !== undefined) {
    amount = { kind: 'two', out, in: into };
  } else {
    const column = numeric.find((i) => /amount/.test(names[i] ?? '')) ?? numeric[0] ?? date;
    const values = filled(columns[column] ?? []).map((cell) => {
      const parsed = parseAmount(cell, 'USD');
      return parsed.ok ? parsed.value : 0;
    });
    const positive = values.filter((v) => v > 0).length;
    const negative = values.filter((v) => v < 0).length;
    amount = { kind: 'one', column, moneyOut: positive > negative ? 'positive' : 'negative' };
  }

  const used = new Set([
    date,
    ...(amount.kind === 'one' ? [amount.column] : [amount.out, amount.in]),
  ]);
  const text = columns.map((_, i) => i).filter((i) => !used.has(i));
  const length = (i: number) => (columns[i] ?? []).join('').length;
  const description =
    text.find((i) => DESCRIPTION_NAMES.test(names[i] ?? '')) ??
    text.reduce<number | undefined>(
      (best, i) => (best === undefined || length(i) > length(best) ? i : best),
      undefined,
    ) ??
    0;

  return { key: layoutKey(rows, hasHeader), hasHeader, date, description, amount, name: '' };
}

type Read = { ok: true; rows: LayoutRow[] } | { ok: false; error: string };

/** Reads every row the layout's way. All or nothing, like the known banks' files. */
export function readWithLayout(
  rows: readonly (readonly string[])[],
  layout: CsvLayout,
  currency: CurrencyCode,
): Read {
  const read: LayoutRow[] = [];
  const start = layout.hasHeader ? 1 : 0;
  for (const [i, row] of rows.slice(start).entries()) {
    if (isBlank(row)) continue;
    const line = start + i + 1;
    const cell = (column: number) => (row[column] ?? '').trim();
    const date = parseBankDate(cell(layout.date));
    if (!date)
      return { ok: false, error: `Line ${String(line)}: Not a date: “${cell(layout.date)}”` };

    let amount: Minor;
    if (layout.amount.kind === 'one') {
      const parsed = parseAmount(cell(layout.amount.column), currency);
      if (!parsed.ok) return { ok: false, error: `Line ${String(line)}: ${parsed.error}` };
      amount = layout.amount.moneyOut === 'positive' ? negate(parsed.value) : parsed.value;
    } else {
      const part = (column: number): Minor | string => {
        if (cell(column) === '') return ZERO;
        const parsed = parseAmount(cell(column), currency);
        return parsed.ok ? abs(parsed.value) : parsed.error;
      };
      const out = part(layout.amount.out);
      const into = part(layout.amount.in);
      if (typeof out === 'string') return { ok: false, error: `Line ${String(line)}: ${out}` };
      if (typeof into === 'string') return { ok: false, error: `Line ${String(line)}: ${into}` };
      amount = minor(into - out);
    }
    read.push({ line, date, amount, description: cell(layout.description) });
  }
  return { ok: true, rows: read };
}
