import { describe, expect, it } from 'vitest';
import amexExtendedCsv from './fixtures/amex-extended.csv?raw';
import amexCsv from './fixtures/amex.csv?raw';
import chaseCardCsv from './fixtures/chase-card.csv?raw';
import chaseCheckingCsv from './fixtures/chase-checking.csv?raw';
import wellsFargoCsv from './fixtures/wells-fargo.csv?raw';
import { detectFormat, parseStatement, type ParsedStatement } from './formats';

const FIXTURES: Record<string, string> = {
  'chase-card.csv': chaseCardCsv,
  'chase-checking.csv': chaseCheckingCsv,
  'amex.csv': amexCsv,
  'amex-extended.csv': amexExtendedCsv,
};
const fixture = (name: string) => FIXTURES[name] ?? '';

function parsed(text: string): ParsedStatement {
  const result = parseStatement(text);
  if (!result.ok) throw new Error(result.error);
  return result.statement;
}

describe('detectFormat', () => {
  it('recognizes each export by its header, ignoring case, spacing and extra columns', () => {
    expect(
      detectFormat([
        'Transaction Date',
        'Post Date',
        'Description',
        'Category',
        'Type',
        'Amount',
        'Memo',
      ]),
    ).toBe('chase-card');
    expect(
      detectFormat([
        'Details',
        'Posting Date',
        'Description',
        'Amount',
        'Type',
        'Balance',
        'Check or Slip #',
      ]),
    ).toBe('chase-checking');
    expect(detectFormat(['Date', 'Description', 'Amount'])).toBe('amex');
    expect(detectFormat([' date ', 'DESCRIPTION', 'amount', 'Category'])).toBe('amex');
    expect(detectFormat(['Date', 'Payee', 'Amount'])).toBeNull();
  });
});

describe('Chase credit card export', () => {
  const statement = parsed(fixture('chase-card.csv'));

  it('uses the transaction date and keeps Chase’s signs (purchases negative)', () => {
    expect(statement.format).toBe('chase-card');
    expect(statement.rows[0]).toMatchObject({
      line: 2,
      date: '2026-12-03',
      amount: -625,
      description: 'SQ *BLUE BOTTLE COFFEE',
      bankCategory: 'Food & Drink',
      bankType: 'Sale',
    });
    expect(statement.rows.find((r) => r.bankType === 'Return')?.amount).toBe(1999);
  });

  it('keeps card payments as money in on the card', () => {
    const payment = statement.rows.find((r) => r.bankType === 'Payment');
    expect(payment).toMatchObject({ amount: 125000, bankCategory: null });
  });

  it('keeps genuinely identical rows', () => {
    expect(statement.rows.filter((r) => r.description === "TRADER JOE'S #123")).toHaveLength(2);
  });

  it('reports the date range with no warnings', () => {
    expect(statement.firstDate).toBe('2026-11-27');
    expect(statement.lastDate).toBe('2026-12-03');
    expect(statement.warnings).toEqual([]);
  });
});

describe('Chase checking export', () => {
  const statement = parsed(fixture('chase-checking.csv'));

  it('handles CRLF, trailing commas and padded descriptions', () => {
    expect(statement.format).toBe('chase-checking');
    expect(statement.rows).toHaveLength(6);
    expect(statement.rows[1]).toMatchObject({
      date: '2026-11-30',
      amount: 450000,
      bankType: 'ACH_CREDIT',
      bankCategory: null,
    });
    const byType = (desc: string) => statement.rows.find((r) => r.description.startsWith(desc));
    expect(byType('PG&E')?.amount).toBe(-14237);
  });
});

describe('Amex export', () => {
  const statement = parsed(fixture('amex.csv'));

  it('flips Amex’s signs so charges are negative', () => {
    expect(statement.format).toBe('amex');
    expect(statement.rows[0]).toMatchObject({ date: '2026-12-04', amount: -2345 });
    expect(statement.rows.find((r) => r.description.startsWith('TARGET'))?.amount).toBe(2500);
  });

  it('marks card payments as money in on the card', () => {
    const payment = statement.rows.find((r) => r.description.includes('PAYMENT'));
    expect(payment).toMatchObject({ description: 'AUTOPAY PAYMENT - THANK YOU', amount: 80000 });
  });

  it('reads the extended export, including multi-line fields and its category', () => {
    const extended = parsed(fixture('amex-extended.csv'));
    expect(extended.rows).toHaveLength(2);
    expect(extended.rows[0]).toMatchObject({
      amount: -2345,
      bankCategory: 'Transportation-Taxis & Coach',
    });
  });
});

describe('Wells Fargo export', () => {
  it('reads the headerless file: date, amount, *, blank, description, signs kept', () => {
    const statement = parsed(wellsFargoCsv);
    expect(statement.format).toBe('wells-fargo');
    expect(statement.rows).toHaveLength(5);
    expect(statement.rows[0]).toEqual({
      line: 1,
      date: '2026-12-08',
      amount: -475,
      description:
        'PURCHASE AUTHORIZED ON 12/06 BLUE BOTTLE COFFEE OAKLAND CA S386340123456789 CARD 0001',
      bankCategory: null,
      bankType: null,
    });
    expect(statement.rows[1]?.amount).toBe(250000);
    expect(statement).toMatchObject({
      firstDate: '2026-11-28',
      lastDate: '2026-12-08',
      warnings: [],
    });
  });

  it('rejects a file whose card purchases are positive', () => {
    const flipped = wellsFargoCsv
      .replace('"-4.75"', '"4.75"')
      .replace('"-62.10"', '"62.10"')
      .replace('"-15.49"', '"15.49"');
    const result = parseStatement(flipped);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.error).toMatch(/reversed/);
  });
});

describe('sign checks', () => {
  it('rejects an Amex file whose payments are positive (already flipped)', () => {
    const result = parseStatement(
      'Date,Description,Amount\n11/29/2026,AUTOPAY PAYMENT - THANK YOU,800.00\n',
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/look reversed/);
  });

  it('rejects a Chase card file whose payments are negative', () => {
    const result = parseStatement(
      'Transaction Date,Post Date,Description,Category,Type,Amount\n' +
        '11/28/2026,11/28/2026,AUTOMATIC PAYMENT - THANK,,Payment,-1250.00\n',
    );
    expect(result.ok).toBe(false);
  });

  it('rejects a Chase checking file whose debits are positive', () => {
    const result = parseStatement(
      'Details,Posting Date,Description,Amount,Type,Balance\nDEBIT,11/28/2026,PG&E,142.37,ACH_DEBIT,100.00\n',
    );
    expect(result.ok).toBe(false);
  });

  it('warns, but imports, when a file has nothing to check signs against', () => {
    const statement = parsed('Date,Description,Amount\n12/01/2026,COFFEE,4.50\n');
    expect(statement.rows[0]?.amount).toBe(-450);
    expect(statement.warnings).toHaveLength(1);
  });
});

describe('bad files', () => {
  it('asks for another bank’s columns, then reads its files with them', () => {
    const text = 'Date,Payee,Amount\n12/01/2026,CORNER MARKET,-4.50\n';
    const result = parseStatement(text);
    expect(result.ok).toBe(false);
    if (result.ok || !result.columns) throw new Error('expected columns to choose');
    expect(result.columns.rows[0]).toEqual(['Date', 'Payee', 'Amount']);
    expect(result.columns.guess).toMatchObject({ date: 0, description: 1, hasHeader: true });

    const layout = { ...result.columns.guess, name: 'Credit union' };
    const statement = parseStatement(text, 'USD', [layout]);
    expect(statement.ok && statement.statement).toMatchObject({
      format: 'csv',
      accountName: 'Credit union',
      rows: [{ line: 2, date: '2026-12-01', amount: -450, description: 'CORNER MARKET' }],
    });
  });

  it('rejects the whole file on a bad row, naming the line', () => {
    const result = parseStatement(
      'Date,Description,Amount\n12/01/2026,OK,1.00\n2026-12-02,BAD,2.00\n',
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/^Line 3: Not a date/);
  });

  it('rejects a short row', () => {
    const result = parseStatement('Date,Description,Amount\n12/01/2026,OK\n');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/Line 2 is missing: amount/);
  });

  it('rejects an empty file and accepts a header-only file', () => {
    expect(parseStatement('').ok).toBe(false);
    const empty = parsed('Date,Description,Amount\n');
    expect(empty.rows).toEqual([]);
    expect(empty.firstDate).toBeNull();
    expect(empty.warnings).toEqual([]);
  });
});
