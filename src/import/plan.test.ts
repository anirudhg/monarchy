import { describe, expect, it } from 'vitest';
import { minor } from '../domain/money';
import type { StatementRow } from './formats';
import { comparableDescription, keyRows, planImport, type ExistingTransaction } from './plan';

let line = 1;
function row(date: string, amount: number, description: string): StatementRow {
  return {
    line: ++line,
    date,
    amount: minor(amount),
    description,
    bankCategory: null,
    bankType: null,
    isCardPayment: false,
    isTransfer: false,
  };
}

function statement(rows: StatementRow[]) {
  const dates = rows.map((r) => r.date).sort();
  return { rows, firstDate: dates[0] ?? null, lastDate: dates.at(-1) ?? null };
}

/** Simulate storing a plan's added rows, as the importer does. */
function stored(rows: { dedupKey: string; date: string; amount: number; description: string }[]) {
  return rows.map((r, i): ExistingTransaction => ({
    id: `t${String(i)}-${r.dedupKey}`,
    date: r.date,
    amount: minor(r.amount),
    description: r.description,
    merchant: r.description,
    dedupKey: r.dedupKey,
  }));
}

const A = 'acct-a';

describe('keyRows', () => {
  it('numbers identical rows and ignores case and spacing in descriptions', () => {
    const keys = keyRows([
      row('2026-12-02', -8410, "TRADER JOE'S #123"),
      row('2026-12-02', -8410, "trader  joe's #123"),
      row('2026-12-02', -8410, "TRADER JOE'S #123 "),
    ]).map((r) => r.dedupKey);
    expect(keys).toEqual([
      "2026-12-02|-8410|TRADER JOE'S #123#1",
      "2026-12-02|-8410|TRADER JOE'S #123#2",
      "2026-12-02|-8410|TRADER JOE'S #123#3",
    ]);
  });

  it('does not depend on the account, so rows can be keyed before a new account exists', () => {
    const [a] = keyRows([row('2026-12-02', -100, 'X')]);
    expect(a?.dedupKey).toBe('2026-12-02|-100|X#1');
  });

  it('adds a cleaned-up merchant name', () => {
    expect(keyRows([row('2026-12-02', -625, 'SQ *BLUE BOTTLE COFFEE')])[0]?.merchant).toBe(
      'Blue Bottle Coffee',
    );
  });

  it('compares descriptions without case or extra spaces', () => {
    expect(comparableDescription('  Pg&e   web ')).toBe('PG&E WEB');
  });
});

describe('planImport', () => {
  const november = [
    row('2026-11-01', -500, 'COFFEE'),
    row('2026-11-15', -8410, 'GROCERIES'),
    row('2026-11-30', 450000, 'PAYROLL'),
  ];

  it('adds everything into an empty account', () => {
    const plan = planImport(A, statement(november), []);
    expect(plan.added).toHaveLength(3);
    expect(plan.duplicates).toEqual([]);
    expect(plan.review).toEqual([]);
  });

  it('adds nothing when the same file is imported again', () => {
    const first = planImport(A, statement(november), []);
    const again = planImport(A, statement(november), stored(first.added));
    expect(again.added).toEqual([]);
    expect(again.duplicates).toHaveLength(3);
    expect(again.review).toEqual([]);
  });

  it('adds only the new part of an overlapping file', () => {
    const first = planImport(A, statement(november), []);
    const overlapping = [
      row('2026-11-15', -8410, 'GROCERIES'),
      row('2026-11-30', 450000, 'PAYROLL'),
      row('2026-12-03', -1549, 'NETFLIX'),
    ];
    const plan = planImport(A, statement(overlapping), stored(first.added));
    expect(plan.added.map((r) => r.description)).toEqual(['NETFLIX']);
    expect(plan.duplicates).toHaveLength(2);
  });

  it('keeps two genuine identical charges on the same day, once each', () => {
    const twice = [row('2026-12-02', -8410, 'GROCERIES'), row('2026-12-02', -8410, 'GROCERIES')];
    const first = planImport(A, statement(twice), []);
    expect(first.added).toHaveLength(2);
    const again = planImport(A, statement(twice), stored(first.added));
    expect(again.added).toEqual([]);
    expect(again.duplicates).toHaveLength(2);
  });

  it('adds a second identical charge that shows up in a later file', () => {
    const first = planImport(A, statement([row('2026-12-02', -8410, 'GROCERIES')]), []);
    const later = planImport(
      A,
      statement([row('2026-12-02', -8410, 'GROCERIES'), row('2026-12-02', -8410, 'GROCERIES')]),
      stored(first.added),
    );
    expect(later.added).toHaveLength(1);
    expect(later.duplicates).toHaveLength(1);
  });

  it('sends a likely duplicate to review when the bank changed the date', () => {
    const first = planImport(A, statement(november), []);
    const reExport = [
      row('2026-11-01', -500, 'COFFEE'),
      row('2026-11-16', -8410, 'GROCERIES'), // was 11-15
      row('2026-11-30', 450000, 'PAYROLL'),
    ];
    const plan = planImport(A, statement(reExport), stored(first.added));
    expect(plan.added).toEqual([]);
    expect(plan.duplicates).toHaveLength(2);
    expect(plan.review).toHaveLength(1);
    expect(plan.review[0]?.row.date).toBe('2026-11-16');
    expect(plan.review[0]?.existing.date).toBe('2026-11-15');
  });

  it('sends a likely duplicate to review when the bank changed the description', () => {
    const first = planImport(A, statement([row('2026-11-10', -2999, 'AMZN MKTP US*1A2B3C')]), []);
    const plan = planImport(
      A,
      statement([row('2026-11-10', -2999, 'AMAZON.COM*1A2B3C')]),
      stored(first.added),
    );
    expect(plan.review).toHaveLength(1);
    expect(plan.added).toEqual([]);
  });

  it('does not flag repeat purchases that are both in the file', () => {
    // Coffee every day: all present in the new file, so nothing is orphaned.
    const week = [1, 2, 3, 4].map((d) => row(`2026-11-0${String(d)}`, -500, 'COFFEE'));
    const first = planImport(A, statement(week.slice(0, 2)), []);
    const plan = planImport(A, statement(week), stored(first.added));
    expect(plan.review).toEqual([]);
    expect(plan.added).toHaveLength(2);
    expect(plan.duplicates).toHaveLength(2);
  });

  it('ignores earlier transactions outside the new file’s date range', () => {
    const first = planImport(A, statement([row('2026-10-30', -500, 'COFFEE')]), []);
    // The new file starts 11-01, so the 10-30 transaction isn't an orphan.
    const plan = planImport(A, statement([row('2026-11-01', -500, 'COFFEE')]), stored(first.added));
    expect(plan.review).toEqual([]);
    expect(plan.added).toHaveLength(1);
  });

  it('does not pair amounts that differ, or dates more than 3 days apart', () => {
    const first = planImport(
      A,
      statement([
        row('2026-11-01', -500, 'A'),
        row('2026-11-10', -700, 'B'),
        row('2026-11-20', -1, 'END'),
      ]),
      [],
    );
    const plan = planImport(
      A,
      statement([
        row('2026-11-01', -501, 'A'),
        row('2026-11-14', -700, 'B'),
        row('2026-11-20', -1, 'END'),
      ]),
      stored(first.added),
    );
    expect(plan.review).toEqual([]);
    expect(plan.added).toHaveLength(2);
  });

  it('pairs each earlier transaction at most once, preferring the same description', () => {
    // A shared row on 11-09 makes both files cover 11-10.
    const first = planImport(
      A,
      statement([
        row('2026-11-09', -1, 'START'),
        row('2026-11-10', -500, 'COFFEE'),
        row('2026-11-10', -500, 'TEA'),
      ]),
      [],
    );
    const plan = planImport(
      A,
      statement([
        row('2026-11-09', -1, 'START'),
        row('2026-11-11', -500, 'TEA'),
        row('2026-11-11', -500, 'COFFEE'),
        row('2026-11-11', -500, 'JUICE'),
      ]),
      stored(first.added),
    );
    expect(plan.review.map((p) => [p.row.description, p.existing.description])).toEqual([
      ['TEA', 'TEA'],
      ['COFFEE', 'COFFEE'],
    ]);
    expect(plan.added.map((r) => r.description)).toEqual(['JUICE']);
  });

  it('handles an empty file', () => {
    const plan = planImport(A, { rows: [], firstDate: null, lastDate: null }, []);
    expect(plan).toEqual({ accountId: A, added: [], duplicates: [], review: [] });
  });
});
