import type { IsoDate, StatementSource } from '../domain/model';
import { negate, parseAmount, type CurrencyCode, type Minor } from '../domain/money';
import { parseCsv } from './csv';
import { parseUsDate } from './dates';

export type SourceFormat = StatementSource;

export const FORMAT_LABEL: Record<SourceFormat, string> = {
  'chase-card': 'Chase credit card',
  'chase-checking': 'Chase checking',
  amex: 'Amex card',
};

/** One transaction from a statement, normalized: amounts are negative for money out. */
export interface StatementRow {
  /** 1-based line in the file, for error messages. */
  line: number;
  date: IsoDate;
  amount: Minor;
  description: string;
  bankCategory: string | null;
  bankType: string | null;
  /** Paying a credit card (from either side). Excluded from income and spending. */
  isCardPayment: boolean;
  /** Moving money between your own accounts. Excluded from income and spending. */
  isTransfer: boolean;
}

export interface ParsedStatement {
  format: SourceFormat;
  rows: StatementRow[];
  /** Earliest and latest transaction dates. Null for a file with no transactions. */
  firstDate: IsoDate | null;
  lastDate: IsoDate | null;
  warnings: string[];
}

export type ParseStatementResult =
  { ok: true; statement: ParsedStatement } | { ok: false; error: string };

interface FormatSpec {
  format: SourceFormat;
  required: readonly string[];
  /** Builds a row from named fields, or returns an error message. */
  toRow: (
    get: (column: string) => string,
    currency: CurrencyCode,
  ) => Omit<StatementRow, 'line'> | string;
  /** Checks the file's sign convention as a whole. */
  checkSigns: (rows: readonly RawSignRow[]) => SignCheck;
}

interface RawSignRow {
  raw: Minor;
  description: string;
  type: string | null;
  details: string | null;
}

type SignCheck =
  { result: 'ok' } | { result: 'reversed'; why: string } | { result: 'unverified'; why: string };

// Amex payment descriptions: "AUTOPAY PAYMENT - THANK YOU", "ONLINE PAYMENT - THANK YOU", ...
const AMEX_PAYMENT = /PAYMENT\s*-\s*THANK YOU|AUTOPAY PAYMENT|ONLINE PAYMENT|MOBILE PAYMENT/i;
// Checking-side payments to a card: "CHASE CREDIT CRD AUTOPAY", "Payment to Chase card ending in 1234",
// "AMERICAN EXPRESS ACH PMT", "AMEX EPAYMENT".
const CHECKING_CARD_PAYMENT =
  /CHASE CREDIT CRD|PAYMENT TO CHASE CARD|AMERICAN EXPRESS|AMEX E-?PAYMENT/i;
// Checking-side moves between your own accounts.
const CHECKING_OWN_TRANSFER = /ONLINE TRANSFER (TO|FROM)|^TRANSFER (TO|FROM)/i;

type Field<T> = { ok: true; value: T } | { ok: false; error: string };

function dateField(text: string): Field<IsoDate> {
  const value = parseUsDate(text);
  return value === null
    ? { ok: false, error: `Not a date (expected MM/DD/YYYY): "${text}"` }
    : { ok: true, value };
}

const SPECS: readonly FormatSpec[] = [
  {
    format: 'chase-card',
    required: ['transaction date', 'post date', 'description', 'category', 'type', 'amount'],
    toRow(get, currency) {
      const date = dateField(get('transaction date'));
      if (!date.ok) return date.error;
      const amount = parseAmount(get('amount'), currency);
      if (!amount.ok) return amount.error;
      const type = get('type').trim();
      return {
        date: date.value,
        amount: amount.value, // Chase cards already use negative = purchase.
        description: get('description').trim(),
        bankCategory: get('category').trim() || null,
        bankType: type || null,
        isCardPayment: type.toLowerCase() === 'payment',
        isTransfer: false,
      };
    },
    checkSigns(rows) {
      const payments = rows.filter((r) => r.type?.toLowerCase() === 'payment');
      if (payments.length === 0) {
        return { result: 'unverified', why: 'no card payments in this file' };
      }
      return payments.every((r) => r.raw < 0)
        ? {
            result: 'reversed',
            why: 'card payments are negative, but Chase shows them as positive',
          }
        : { result: 'ok' };
    },
  },
  {
    format: 'chase-checking',
    required: ['details', 'posting date', 'description', 'amount', 'type', 'balance'],
    toRow(get, currency) {
      const date = dateField(get('posting date'));
      if (!date.ok) return date.error;
      const amount = parseAmount(get('amount'), currency);
      if (!amount.ok) return amount.error;
      const description = get('description').trim();
      const type = get('type').trim();
      return {
        date: date.value,
        amount: amount.value, // Chase checking already uses negative = money out.
        description,
        bankCategory: null,
        bankType: type || null,
        isCardPayment: amount.value < 0 && CHECKING_CARD_PAYMENT.test(description),
        isTransfer: type.toUpperCase() === 'ACCT_XFER' || CHECKING_OWN_TRANSFER.test(description),
      };
    },
    checkSigns(rows) {
      const debits = rows.filter((r) => r.details?.toUpperCase() === 'DEBIT' && r.raw !== 0);
      const credits = rows.filter((r) => r.details?.toUpperCase() === 'CREDIT' && r.raw !== 0);
      if (debits.length === 0 && credits.length === 0) {
        return { result: 'unverified', why: 'no DEBIT or CREDIT rows in this file' };
      }
      const reversed = debits.every((r) => r.raw > 0) && credits.every((r) => r.raw < 0);
      return reversed
        ? { result: 'reversed', why: 'DEBIT rows are positive, but Chase shows them as negative' }
        : { result: 'ok' };
    },
  },
  {
    // Checked last: its columns are a subset of the others'.
    format: 'amex',
    required: ['date', 'description', 'amount'],
    toRow(get, currency) {
      const date = dateField(get('date'));
      if (!date.ok) return date.error;
      const raw = parseAmount(get('amount'), currency);
      if (!raw.ok) return raw.error;
      const description = get('description').trim();
      return {
        date: date.value,
        amount: negate(raw.value), // Amex uses positive = charge; we use negative = money out.
        description,
        bankCategory: get('category').trim() || null, // only in the extended export
        bankType: null,
        isCardPayment: AMEX_PAYMENT.test(description),
        isTransfer: false,
      };
    },
    checkSigns(rows) {
      const payments = rows.filter((r) => AMEX_PAYMENT.test(r.description));
      if (payments.length === 0) {
        return { result: 'unverified', why: 'no card payments in this file' };
      }
      return payments.every((r) => r.raw > 0)
        ? { result: 'reversed', why: 'card payments are positive, but Amex shows them as negative' }
        : { result: 'ok' };
    },
  },
];

const normalizeHeader = (header: string) => header.trim().toLowerCase().replace(/\s+/g, ' ');

/** Which format a header row belongs to, or null. */
export function detectFormat(header: readonly string[]): SourceFormat | null {
  const names = new Set(header.map(normalizeHeader));
  return SPECS.find((spec) => spec.required.every((column) => names.has(column)))?.format ?? null;
}

/**
 * Parse a Chase or Amex CSV export. All-or-nothing: any bad row rejects the
 * whole file, so a half-imported statement can't happen.
 */
export function parseStatement(text: string, currency: CurrencyCode = 'USD'): ParseStatementResult {
  const csv = parseCsv(text);
  if (!csv.ok) return { ok: false, error: csv.error };
  const [header, ...body] = csv.rows;
  if (!header) return { ok: false, error: 'The file is empty.' };

  const format = detectFormat(header);
  const spec = SPECS.find((s) => s.format === format);
  if (!spec) {
    return {
      ok: false,
      error:
        'This doesn’t look like a Chase or Amex CSV export. ' +
        `Its columns are: ${header.map((h) => h.trim()).join(', ')}.`,
    };
  }

  const index = new Map(header.map((name, i) => [normalizeHeader(name), i]));
  const rows: StatementRow[] = [];
  const signRows: RawSignRow[] = [];

  for (const [i, fields] of body.entries()) {
    const line = i + 2;
    const get = (column: string) => {
      const at = index.get(column);
      return at === undefined ? '' : (fields[at] ?? '');
    };
    const missing = spec.required.filter((column) => (index.get(column) ?? 0) >= fields.length);
    if (missing.length > 0) {
      return { ok: false, error: `Line ${String(line)} is missing: ${missing.join(', ')}.` };
    }
    const row = spec.toRow(get, currency);
    if (typeof row === 'string') return { ok: false, error: `Line ${String(line)}: ${row}` };
    rows.push({ line, ...row });
    signRows.push({
      raw: format === 'amex' ? negate(row.amount) : row.amount,
      description: row.description,
      type: row.bankType,
      details: get('details').trim() || null,
    });
  }

  const warnings: string[] = [];
  const signs = spec.checkSigns(signRows);
  if (signs.result === 'reversed') {
    return {
      ok: false,
      error: `The amounts in this file look reversed (${signs.why}). Nothing was imported.`,
    };
  }
  if (signs.result === 'unverified' && rows.length > 0) {
    warnings.push(`Couldn’t double-check the sign of amounts: ${signs.why}.`);
  }

  const dates = rows.map((r) => r.date).sort();
  return {
    ok: true,
    statement: {
      format: spec.format,
      rows,
      firstDate: dates[0] ?? null,
      lastDate: dates.at(-1) ?? null,
      warnings,
    },
  };
}
