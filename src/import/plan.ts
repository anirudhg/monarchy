import type { Id, IsoDate, Transaction } from '../domain/model';
import type { Minor } from '../domain/money';
import { daysBetween } from './dates';
import type { ParsedStatement, StatementRow } from './formats';
import { normalizeMerchant } from './merchant';

/**
 * Duplicate detection for imports. See docs/decisions/0010-duplicate-detection.md.
 *
 * 1. Exact: each row gets a key from (date, amount, description) plus an occurrence
 *    counter for identical rows in the same file. Keys are compared within one
 *    account (storage indexes them by account), so they don't contain the account id,
 *    which lets rows be keyed before a new account exists. Re-importing the same or
 *    an overlapping file produces the same keys, so those rows are skipped. Two real
 *    identical charges on one day are #1 and #2, so both are kept.
 * 2. Near-match: a statement covers every transaction between its first and last date.
 *    If an earlier transaction in that span is missing from the new file ("orphan"),
 *    and a new row has the same amount within 3 days, the bank probably changed the
 *    date or description. That pair goes to the user for review instead of being guessed.
 */

export const NEAR_MATCH_DAYS = 3;

export interface PlannedRow extends StatementRow {
  merchant: string;
  dedupKey: string;
}

export interface ReviewPair {
  row: PlannedRow;
  /** The earlier transaction this row may duplicate. */
  existing: ExistingTransaction;
}

export interface ImportPlan {
  accountId: Id;
  /** Rows to add. */
  added: PlannedRow[];
  /** Rows already imported (exact match). Skipped. */
  duplicates: PlannedRow[];
  /** Rows that may duplicate an earlier transaction. The user decides. */
  review: ReviewPair[];
}

/** The fields of a stored transaction that duplicate detection needs. */
export type ExistingTransaction = Pick<
  Transaction,
  'id' | 'date' | 'amount' | 'description' | 'merchant' | 'dedupKey'
>;

/** Description as compared for duplicates: case and spacing don't matter. */
export function comparableDescription(description: string): string {
  return description.replace(/\s+/g, ' ').trim().toUpperCase();
}

function baseKey(date: IsoDate, amount: Minor, description: string): string {
  return [date, String(amount), comparableDescription(description)].join('|');
}

/** Assign dedup keys to a file's rows, numbering identical rows #1, #2, ... */
export function keyRows(rows: readonly StatementRow[]): PlannedRow[] {
  const seen = new Map<string, number>();
  return rows.map((row) => {
    const base = baseKey(row.date, row.amount, row.description);
    const occurrence = (seen.get(base) ?? 0) + 1;
    seen.set(base, occurrence);
    return {
      ...row,
      merchant: normalizeMerchant(row.description),
      dedupKey: `${base}#${String(occurrence)}`,
    };
  });
}

/**
 * Plan importing one statement into an account, given that account's existing
 * transactions (at least those within NEAR_MATCH_DAYS of the statement's dates).
 * `accountId` is a label carried into the plan; it can be a placeholder for an
 * account that doesn't exist yet.
 */
export function planImport(
  accountId: Id,
  statement: Pick<ParsedStatement, 'rows' | 'firstDate' | 'lastDate'>,
  existing: readonly ExistingTransaction[],
): ImportPlan {
  const rows = keyRows(statement.rows);
  const existingKeys = new Set(existing.map((t) => t.dedupKey));
  const fileKeys = new Set(rows.map((r) => r.dedupKey));

  const duplicates: PlannedRow[] = [];
  const candidates: PlannedRow[] = [];
  for (const row of rows) {
    (existingKeys.has(row.dedupKey) ? duplicates : candidates).push(row);
  }

  // Earlier transactions inside this file's date span that the file doesn't contain.
  const { firstDate, lastDate } = statement;
  const orphans =
    firstDate && lastDate
      ? existing.filter(
          (t) => t.date >= firstDate && t.date <= lastDate && !fileKeys.has(t.dedupKey),
        )
      : [];

  const paired = new Set<Id>();
  const review: ReviewPair[] = [];
  const added: PlannedRow[] = [];

  for (const row of candidates) {
    const near = orphans
      .filter(
        (t) =>
          !paired.has(t.id) &&
          t.amount === row.amount &&
          Math.abs(daysBetween(t.date, row.date)) <= NEAR_MATCH_DAYS,
      )
      // Prefer the same description, then the closest date.
      .sort(
        (a, b) =>
          Number(comparableDescription(b.description) === comparableDescription(row.description)) -
            Number(
              comparableDescription(a.description) === comparableDescription(row.description),
            ) || Math.abs(daysBetween(a.date, row.date)) - Math.abs(daysBetween(b.date, row.date)),
      )[0];

    if (near) {
      paired.add(near.id);
      review.push({ row, existing: near });
    } else {
      added.push(row);
    }
  }

  return { accountId, added, duplicates, review };
}
