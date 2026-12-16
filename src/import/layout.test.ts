import { describe, expect, it } from 'vitest';
import { guessLayout, layoutKey, readWithLayout, type CsvLayout } from './layout';

const rows = (text: string) => text.split('\n').map((line) => line.split(','));

const CREDIT_UNION = rows(
  [
    'Posted,Payee,Memo,Withdrawal,Deposit,Balance',
    '2026-12-03,CORNER MARKET,POS,12.50,,987.50',
    '2026-12-02,ACME CORP PAYROLL,ACH,,1000.00,1000.00',
  ].join('\n'),
);

const CARD = rows(
  [
    'Date,Description,Amount',
    '12/03/2026,CORNER MARKET,12.50',
    '12/02/2026,BOOKSHOP,30.00',
    '12/01/2026,PAYMENT THANK YOU,-200.00',
  ].join('\n'),
);

const HEADERLESS = rows(
  ['12/03/2026,CORNER MARKET,-12.50', '12/02/2026,PAYROLL,1000.00'].join('\n'),
);

describe('layoutKey', () => {
  it('is the column names, ignoring case and spacing, or the column count without them', () => {
    expect(layoutKey(CARD, true)).toBe('names:date|description|amount');
    expect(layoutKey([[' DATE ', 'Description ', 'amount']], true)).toBe(
      'names:date|description|amount',
    );
    expect(layoutKey(HEADERLESS, false)).toBe('columns:3');
  });
});

describe('guessLayout', () => {
  it('finds separate money out and money in columns, by name', () => {
    expect(guessLayout(CREDIT_UNION)).toEqual({
      key: 'names:posted|payee|memo|withdrawal|deposit|balance',
      hasHeader: true,
      date: 0,
      description: 1,
      amount: { kind: 'two', out: 3, in: 4 },
      name: '',
    });
  });

  it('takes positive as money out when most amounts are positive, as on cards', () => {
    expect(guessLayout(CARD)).toMatchObject({
      hasHeader: true,
      date: 0,
      description: 1,
      amount: { kind: 'one', column: 2, moneyOut: 'positive' },
    });
  });

  it('gives up on a file that isn’t a statement', () => {
    expect(guessLayout(rows('Name,Phone\nAda,1\nBo,2'))).toBeNull();
    expect(guessLayout(rows('Date,Note\n12/01/2026,hello'))).toBeNull();
  });

  it('sees a file without column names, with money out negative', () => {
    expect(guessLayout(HEADERLESS)).toMatchObject({
      key: 'columns:3',
      hasHeader: false,
      date: 0,
      description: 1,
      amount: { kind: 'one', column: 2, moneyOut: 'negative' },
    });
  });
});

describe('readWithLayout', () => {
  const guess = (rows: string[][]): CsvLayout => {
    const found = guessLayout(rows);
    if (!found) throw new Error('expected a guess');
    return found;
  };
  const layout = (change: Partial<CsvLayout>): CsvLayout => ({ ...guess(CARD), ...change });

  it('reads rows the layout’s way, money out negative', () => {
    const read = readWithLayout(CARD, layout({}), 'USD');
    expect(read).toEqual({
      ok: true,
      rows: [
        { line: 2, date: '2026-12-03', amount: -1250, description: 'CORNER MARKET' },
        { line: 3, date: '2026-12-02', amount: -3000, description: 'BOOKSHOP' },
        { line: 4, date: '2026-12-01', amount: 20000, description: 'PAYMENT THANK YOU' },
      ],
    });
  });

  it('reads ISO dates and separate out and in columns', () => {
    const read = readWithLayout(CREDIT_UNION, guess(CREDIT_UNION), 'USD');
    expect(read.ok && read.rows.map((r) => [r.date, r.amount])).toEqual([
      ['2026-12-03', -1250],
      ['2026-12-02', 100000],
    ]);
  });

  it('rejects the whole file on a bad row, naming the line', () => {
    const bad = [...CARD, ['13/45/2026', 'X', '1.00']];
    expect(readWithLayout(bad, layout({}), 'USD')).toEqual({
      ok: false,
      error: 'Line 5: Not a date: “13/45/2026”',
    });
    const noAmount = [...CARD, ['12/01/2026', 'X', 'n/a']];
    const result = readWithLayout(noAmount, layout({}), 'USD');
    expect(!result.ok && result.error).toMatch(/^Line 5: Not an amount/);
  });

  it('skips blank lines at the end', () => {
    expect(readWithLayout([...HEADERLESS, ['']], guess(HEADERLESS), 'USD')).toMatchObject({
      ok: true,
      rows: [{ line: 1 }, { line: 2 }],
    });
  });
});
