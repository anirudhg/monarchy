import { describe, expect, it } from 'vitest';
import type { Account } from '../domain/model';
import { minor } from '../domain/money';
import {
  choiceKey,
  dateSpans,
  newAccountName,
  planBatch,
  readStatementFile,
  suggestAccount,
  type BatchFile,
} from './batch';
import type { ParsedStatement, StatementRow } from './formats';

function account(partial: Partial<Account> & Pick<Account, 'id'>): Account {
  return {
    householdId: 'h',
    name: 'x',
    institution: 'chase',
    kind: 'credit_card',
    last4: null,
    currency: 'USD',
    createdAt: '2026-12-09T00:00:00Z',
    ...partial,
  };
}

const noHints = { last4: null, from: null, to: null };

describe('suggestAccount', () => {
  const card1234 = account({ id: 'c1234', last4: '1234' });
  const card9999 = account({ id: 'c9999', last4: '9999' });
  const checking = account({ id: 'chk', kind: 'checking' });
  const amex = account({ id: 'amex', institution: 'amex' });

  it('matches the last 4 digits from the file name', () => {
    expect(
      suggestAccount('chase-card', { ...noHints, last4: '9999' }, [card1234, card9999]),
    ).toEqual({
      kind: 'existing',
      accountId: 'c9999',
    });
  });

  it('suggests a new account for unknown last 4 digits', () => {
    expect(suggestAccount('chase-card', { ...noHints, last4: '5555' }, [card1234])).toMatchObject({
      kind: 'new',
      key: 'new:chase-card:5555',
      name: 'Chase card ••5555',
      institution: 'chase',
      accountKind: 'credit_card',
      last4: '5555',
    });
  });

  it('uses the only compatible account when the file name has no digits', () => {
    expect(suggestAccount('amex', noHints, [card1234, checking, amex])).toEqual({
      kind: 'existing',
      accountId: 'amex',
    });
  });

  it('suggests a new account when there is none of that type', () => {
    expect(suggestAccount('chase-checking', noHints, [card1234, amex])).toMatchObject({
      kind: 'new',
      name: 'Chase checking',
    });
  });

  it('never puts a file into an account of another type', () => {
    const choice = suggestAccount('chase-checking', noHints, [card1234]);
    expect(choice.kind).toBe('new');
  });

  it('puts a Wells Fargo file into the Wells Fargo account, whatever its type', () => {
    const wf = account({ id: 'wf', institution: 'wells-fargo', kind: 'checking' });
    expect(suggestAccount('wells-fargo', noHints, [card1234, wf])).toEqual({
      kind: 'existing',
      accountId: 'wf',
    });
    expect(suggestAccount('wells-fargo', noHints, [card1234])).toMatchObject({
      kind: 'new',
      name: 'Wells Fargo',
      institution: 'wells-fargo',
    });
  });

  it('puts another bank’s file into the account named with its columns', () => {
    const union = account({ id: 'cu', institution: 'other', name: 'Credit union' });
    expect(suggestAccount('csv', noHints, [union], 'credit union')).toEqual({
      kind: 'existing',
      accountId: 'cu',
    });
    const citi = suggestAccount('csv', noHints, [union], 'Citi card');
    expect(citi).toMatchObject({ kind: 'new', name: 'Citi card', institution: 'other' });
    // A different name is a different new account.
    expect(choiceKey(citi)).not.toBe(choiceKey(suggestAccount('csv', noHints, [], 'Other')));
  });
});

describe('newAccountName and choiceKey', () => {
  it('names accounts plainly', () => {
    expect(newAccountName('amex', null)).toBe('Amex card');
    expect(newAccountName('chase-checking', '0001')).toBe('Chase checking ••0001');
  });

  it('keys existing and new choices', () => {
    expect(choiceKey({ kind: 'existing', accountId: 'a' })).toBe('a');
    expect(choiceKey(suggestAccount('amex', noHints, []))).toBe('new:amex:');
  });
});

describe('readStatementFile', () => {
  it('keeps an unknown bank’s file, to read again once its columns are chosen', () => {
    const text = 'Date,Payee,Amount\n12/01/2026,CORNER MARKET,-4.50\n';
    const file = readStatementFile('export.csv', text, 'USD');
    expect(file).toMatchObject({ ok: false, text, columns: { guess: { date: 0 } } });
    if (file.ok || !file.columns) throw new Error('expected columns to choose');
    const again = readStatementFile('export.csv', text, 'USD', [
      { ...file.columns.guess, name: 'Credit union' },
    ]);
    expect(again.ok && again.statement.accountName).toBe('Credit union');
  });

  it('parses the file and reads file name hints', () => {
    const file = readStatementFile(
      'Chase1234_Activity20261101_20261130_20261201.CSV',
      'Transaction Date,Post Date,Description,Category,Type,Amount\n11/03/2026,11/04/2026,COFFEE,Food & Drink,Sale,-4.50\n',
      'USD',
    );
    expect(file.ok).toBe(true);
    if (file.ok) {
      expect(file.statement.rows).toHaveLength(1);
      expect(file.hints).toEqual({ last4: '1234', from: '2026-11-01', to: '2026-11-30' });
    }
  });

  it('passes parse errors through with the file name', () => {
    expect(readStatementFile('x.csv', 'nope\n', 'USD')).toMatchObject({
      fileName: 'x.csv',
      ok: false,
    });
  });
});

function statement(rows: [string, number, string][]): ParsedStatement {
  const parsed: StatementRow[] = rows.map(([date, amount, description], i) => ({
    line: i + 2,
    date,
    amount: minor(amount),
    description,
    bankCategory: null,
    bankType: null,
  }));
  const dates = parsed.map((r) => r.date).sort();
  return {
    format: 'amex',
    rows: parsed,
    firstDate: dates[0] ?? null,
    lastDate: dates.at(-1) ?? null,
    warnings: [],
  };
}

describe('planBatch', () => {
  it('does not double-count the same file picked twice', () => {
    const file: BatchFile = {
      fileName: 'activity.csv',
      accountKey: 'new:amex:',
      statement: statement([
        ['2026-11-01', -500, 'COFFEE'],
        ['2026-11-02', -700, 'LUNCH'],
      ]),
    };
    const [first, second] = planBatch([file, { ...file, fileName: 'activity (1).csv' }], new Map());
    expect(first?.plan.added).toHaveLength(2);
    expect(second?.plan.added).toEqual([]);
    expect(second?.plan.duplicates).toHaveLength(2);
  });

  it('adds only the new part of overlapping files picked together', () => {
    const files: BatchFile[] = [
      {
        fileName: 'oct-nov.csv',
        accountKey: 'a',
        statement: statement([
          ['2026-10-15', -1, 'A'],
          ['2026-11-15', -2, 'B'],
        ]),
      },
      {
        fileName: 'nov-dec.csv',
        accountKey: 'a',
        statement: statement([
          ['2026-11-15', -2, 'B'],
          ['2026-12-15', -3, 'C'],
        ]),
      },
    ];
    const plans = planBatch(files, new Map());
    expect(plans.map((p) => p.plan.added.map((r) => r.description))).toEqual([['A', 'B'], ['C']]);
  });

  it('keeps different accounts separate', () => {
    const rows = statement([['2026-11-15', -2, 'SAME']]);
    const plans = planBatch(
      [
        { fileName: 'a.csv', accountKey: 'a', statement: rows },
        { fileName: 'b.csv', accountKey: 'b', statement: rows },
      ],
      new Map(),
    );
    expect(plans.map((p) => p.plan.added.length)).toEqual([1, 1]);
  });

  it('compares against stored transactions', () => {
    const file: BatchFile = {
      fileName: 'x.csv',
      accountKey: 'a',
      statement: statement([['2026-11-01', -500, 'COFFEE']]),
    };
    const existing = new Map([
      [
        'a',
        [
          {
            id: 't1',
            date: '2026-11-01',
            amount: minor(-500),
            description: 'COFFEE',
            merchant: 'Coffee',
            dedupKey: '2026-11-01|-500|COFFEE#1',
          },
        ],
      ],
    ]);
    expect(planBatch([file], existing)[0]?.plan.duplicates).toHaveLength(1);
  });
});

describe('planBatch with a declared export range', () => {
  it('catches a date change on the file’s first transaction', () => {
    const stored = new Map([
      [
        'a',
        [
          {
            id: 't1',
            date: '2026-11-27',
            amount: minor(-1549),
            description: 'NETFLIX',
            merchant: 'Netflix',
            dedupKey: '2026-11-27|-1549|NETFLIX#1',
          },
        ],
      ],
    ]);
    // The re-export moved Netflix to 11-28, making it the file's first transaction.
    const file: BatchFile = {
      fileName: 'Chase1234_Activity20261101_20261231_x.CSV',
      accountKey: 'a',
      statement: statement([
        ['2026-11-28', -1549, 'NETFLIX'],
        ['2026-12-03', -625, 'COFFEE'],
      ]),
    };
    expect(planBatch([file], stored)[0]?.plan.review).toEqual([]); // transactions' own span misses it
    const withRange = planBatch(
      [{ ...file, covers: { from: '2026-11-01', to: '2026-12-31' } }],
      stored,
    );
    expect(withRange[0]?.plan.review).toHaveLength(1);
    expect(withRange[0]?.plan.added.map((r) => r.description)).toEqual(['COFFEE']);
  });
});

describe('dateSpans', () => {
  it('covers every file per account, skipping empty files', () => {
    const spans = dateSpans([
      { fileName: '1', accountKey: 'a', statement: statement([['2026-11-10', -1, 'x']]) },
      {
        fileName: '2',
        accountKey: 'a',
        statement: statement([
          ['2026-10-01', -1, 'x'],
          ['2026-12-01', -1, 'y'],
        ]),
      },
      { fileName: '3', accountKey: 'b', statement: statement([]) },
    ]);
    expect(spans).toEqual(new Map([['a', { from: '2026-10-01', to: '2026-12-01' }]]));
  });

  it('uses a declared export range when there is one', () => {
    const spans = dateSpans([
      {
        fileName: '1',
        accountKey: 'a',
        statement: statement([['2026-11-10', -1, 'x']]),
        covers: { from: '2026-11-01', to: '2026-11-30' },
      },
    ]);
    expect(spans.get('a')).toEqual({ from: '2026-11-01', to: '2026-11-30' });
  });
});
