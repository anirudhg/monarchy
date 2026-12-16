import type { Account, AccountKind, CsvLayout, Id, Institution, IsoDate } from '../domain/model';
import type { CurrencyCode } from '../domain/money';
import { readFileNameHints, type FileNameHints } from './fileName';
import {
  parseStatement,
  type ParsedStatement,
  type SourceFormat,
  type UnknownColumns,
} from './formats';
import { planImport, type ExistingTransaction, type ImportPlan } from './plan';

export type ReadFile =
  | {
      fileName: string;
      ok: false;
      error: string;
      /** Another bank's file: its columns to choose, and its text to read again with them. */
      columns?: UnknownColumns;
      text?: string;
    }
  | { fileName: string; ok: true; statement: ParsedStatement; hints: FileNameHints };

export function readStatementFile(
  fileName: string,
  text: string,
  currency: CurrencyCode,
  layouts: readonly CsvLayout[] = [],
): ReadFile {
  const result = parseStatement(text, currency, layouts);
  if (!result.ok) {
    return result.columns
      ? { fileName, ok: false, error: result.error, columns: result.columns, text }
      : { fileName, ok: false, error: result.error };
  }
  return { fileName, ok: true, statement: result.statement, hints: readFileNameHints(fileName) };
}

const ACCOUNT_TYPE: Record<SourceFormat, { institution: Institution; kind: AccountKind }> = {
  'chase-card': { institution: 'chase', kind: 'credit_card' },
  'chase-checking': { institution: 'chase', kind: 'checking' },
  amex: { institution: 'amex', kind: 'credit_card' },
  // Wells Fargo's download looks the same for every account, so it says neither.
  'wells-fargo': { institution: 'wells-fargo', kind: 'checking' },
  csv: { institution: 'other', kind: 'checking' },
};

export function accountTypeFor(format: SourceFormat) {
  return ACCOUNT_TYPE[format];
}

const ACCOUNT_NAME: Record<SourceFormat, string> = {
  'chase-card': 'Chase card',
  'chase-checking': 'Chase checking',
  amex: 'Amex card',
  'wells-fargo': 'Wells Fargo',
  csv: 'Bank account',
};

/** A new account's name: the bank's, or for another bank's file, the one given with its columns. */
export function newAccountName(
  format: SourceFormat,
  last4: string | null,
  given: string | null = null,
): string {
  const base = given?.trim() || ACCOUNT_NAME[format];
  return last4 ? `${base} ••${last4}` : base;
}

/** Where a file's transactions go: an existing account, or one created on import. */
export type AccountChoice =
  | { kind: 'existing'; accountId: Id }
  | {
      kind: 'new';
      /** Files with the same key share one new account. */
      key: string;
      name: string;
      institution: Institution;
      accountKind: AccountKind;
      last4: string | null;
    };

export function choiceKey(choice: AccountChoice): string {
  return choice.kind === 'existing' ? choice.accountId : choice.key;
}

export function newAccountChoice(
  format: SourceFormat,
  last4: string | null,
  given: string | null = null,
): AccountChoice {
  const { institution, kind } = ACCOUNT_TYPE[format];
  const name = newAccountName(format, last4, given);
  return {
    kind: 'new',
    // Other banks' files share an account only when they're given the same name.
    key: format === 'csv' ? `new:csv:${name.toLowerCase()}` : `new:${format}:${last4 ?? ''}`,
    name,
    institution,
    accountKind: kind,
    last4,
  };
}

/**
 * Accounts a file could go into: same bank and account type. Wells Fargo's and other banks'
 * files don't say the type, so any account of that bank will do.
 */
export function compatibleAccounts(format: SourceFormat, accounts: readonly Account[]): Account[] {
  const { institution, kind } = ACCOUNT_TYPE[format];
  const anyKind = format === 'wells-fargo' || format === 'csv';
  return accounts.filter((a) => a.institution === institution && (anyKind || a.kind === kind));
}

/**
 * Suggest an account for a file: match the last 4 digits from the file name if
 * there are any; otherwise the only compatible account; otherwise a new one.
 * Another bank's file goes into the account with the name given with its columns.
 */
export function suggestAccount(
  format: SourceFormat,
  hints: FileNameHints,
  accounts: readonly Account[],
  given: string | null = null,
): AccountChoice {
  const candidates = compatibleAccounts(format, accounts);
  if (format === 'csv') {
    const name = newAccountName(format, null, given).toLowerCase();
    const named = candidates.find((a) => a.name.toLowerCase() === name);
    return named
      ? { kind: 'existing', accountId: named.id }
      : newAccountChoice(format, null, given);
  }
  if (hints.last4) {
    const match = candidates.find((a) => a.last4 === hints.last4);
    return match
      ? { kind: 'existing', accountId: match.id }
      : newAccountChoice(format, hints.last4);
  }
  const unnumbered = candidates.filter((a) => a.last4 === null);
  const only =
    unnumbered.length === 1 ? unnumbered[0] : candidates.length === 1 ? candidates[0] : undefined;
  return only ? { kind: 'existing', accountId: only.id } : newAccountChoice(format, null);
}

export interface BatchFile {
  fileName: string;
  statement: ParsedStatement;
  accountKey: string;
  /**
   * The dates the export covers, if known (e.g. from a Chase file name). Wider than
   * the transactions' own dates, so a date change on the file's first or last
   * transaction is still caught as a near-match.
   */
  covers?: { from: IsoDate; to: IsoDate } | null;
}

function spanOf(file: BatchFile): { firstDate: IsoDate | null; lastDate: IsoDate | null } {
  return file.covers
    ? { firstDate: file.covers.from, lastDate: file.covers.to }
    : { firstDate: file.statement.firstDate, lastDate: file.statement.lastDate };
}

export interface BatchPlan {
  fileName: string;
  accountKey: string;
  plan: ImportPlan;
}

/**
 * Plan several files at once, in order. Rows added by an earlier file count as
 * existing for later files going into the same account, so picking overlapping
 * files together (or the same file twice) can't double-count.
 */
export function planBatch(
  files: readonly BatchFile[],
  existingByAccount: ReadonlyMap<string, readonly ExistingTransaction[]>,
): BatchPlan[] {
  const known = new Map<string, ExistingTransaction[]>();
  for (const [key, rows] of existingByAccount) known.set(key, [...rows]);

  return files.map((file) => {
    const existing = known.get(file.accountKey) ?? [];
    const plan = planImport(
      file.accountKey,
      { rows: file.statement.rows, ...spanOf(file) },
      existing,
    );
    known.set(file.accountKey, [
      ...existing,
      ...plan.added.map((row) => ({
        id: `planned:${row.dedupKey}`,
        date: row.date,
        amount: row.amount,
        description: row.description,
        merchant: row.merchant,
        dedupKey: row.dedupKey,
      })),
    ]);
    return { fileName: file.fileName, accountKey: file.accountKey, plan };
  });
}

/** The date span planning needs for each account: all its files' dates. */
export function dateSpans(
  files: readonly BatchFile[],
): Map<string, { from: IsoDate; to: IsoDate }> {
  const spans = new Map<string, { from: IsoDate; to: IsoDate }>();
  for (const file of files) {
    const { firstDate, lastDate } = spanOf(file);
    if (!firstDate || !lastDate) continue;
    const span = spans.get(file.accountKey);
    spans.set(file.accountKey, {
      from: span && span.from < firstDate ? span.from : firstDate,
      to: span && span.to > lastDate ? span.to : lastDate,
    });
  }
  return spans;
}
