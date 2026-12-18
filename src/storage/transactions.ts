import type {
  Account,
  Id,
  Import,
  IsoDate,
  Rule,
  StatementSource,
  Transaction,
} from '../domain/model';
import { forAi } from '../ai/redact';
import { merchantKey } from '../domain/merchantKey';
import { bankFallback } from '../domain/bankCategories';
import type { CategoryTree } from '../domain/categories';
import { newestMatch, renameFor, tagsFor } from '../domain/rules';
import type { CurrencyCode } from '../domain/money';
import { daysBetween } from '../import/dates';
import { NEAR_MATCH_DAYS, type ExistingTransaction, type PlannedRow } from '../import/plan';
import { abortQuietly } from './abort';
import { defaultDeps, type Deps } from './households';
import type { MonarchyDb } from './schema';

function shiftDate(date: IsoDate, days: number): IsoDate {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** An account's transactions near a date range: what duplicate detection compares against. */
export async function transactionsNear(
  db: MonarchyDb,
  householdId: Id,
  accountId: Id,
  from: IsoDate,
  to: IsoDate,
): Promise<ExistingTransaction[]> {
  const range = IDBKeyRange.bound(
    [accountId, shiftDate(from, -NEAR_MATCH_DAYS)],
    [accountId, shiftDate(to, NEAR_MATCH_DAYS)],
  );
  const rows = await db.getAllFromIndex('transactions', 'accountId_date', range);
  return rows.filter((t) => t.householdId === householdId);
}

/** All of a household's transactions, newest first. */
export async function listTransactions(db: MonarchyDb, householdId: Id): Promise<Transaction[]> {
  const range = IDBKeyRange.bound([householdId, ''], [householdId, '￿']);
  const rows = await db.getAllFromIndex('transactions', 'householdId_date', range);
  return rows.reverse();
}

/** One of a household's transactions, as saved now; undefined if it's gone or not theirs. */
export async function getTransaction(
  db: MonarchyDb,
  householdId: Id,
  id: Id,
): Promise<Transaction | undefined> {
  const row = await db.get('transactions', id);
  return row?.householdId === householdId ? row : undefined;
}

export async function listImports(db: MonarchyDb, householdId: Id): Promise<Import[]> {
  return db.getAllFromIndex('imports', 'householdId', householdId);
}

export interface ImportCommit {
  householdId: Id;
  accountId: Id;
  source: StatementSource;
  fileName: string;
  currency: CurrencyCode;
  coversFrom: IsoDate;
  coversTo: IsoDate;
  rowCount: number;
  /** Rows to store: the plan's added rows plus any review rows the user chose to keep. */
  rows: readonly PlannedRow[];
  /** Rows skipped as duplicates, for the import's record. */
  skippedCount: number;
  /** The household's rules: each new transaction is filed by the newest one that matches. */
  rules: readonly Rule[];
}

export interface ImportResult {
  importRecord: Import;
  added: number;
  /** Rows that turned out to be stored already (e.g. imported in another tab meanwhile). */
  alreadyStored: number;
}

/** Store one import: see `commitImports`. */
export async function commitImport(
  db: MonarchyDb,
  commit: ImportCommit,
  deps: Deps = defaultDeps,
): Promise<ImportResult> {
  const [result] = await commitImports(db, [], [commit], deps);
  if (!result) throw new Error('commitImports returned no result');
  return result;
}

/**
 * Store new accounts and imports in one transaction: they land together or not at all, so a
 * file that fails doesn't leave the others half saved (audit F8). Each import's account must be
 * in its household (audit F7). Re-checks every dedup key inside the transaction, so a concurrent
 * import can't create duplicates.
 */
export async function commitImports(
  db: MonarchyDb,
  newAccounts: readonly Account[],
  commits: readonly ImportCommit[],
  deps: Deps = defaultDeps,
): Promise<ImportResult[]> {
  const tx = db.transaction(
    ['accounts', 'imports', 'transactions', 'settings', 'categories', 'subcategories', 'aiAnswers'],
    'readwrite',
  );
  try {
    for (const account of newAccounts) await tx.objectStore('accounts').add(account);
    const results: ImportResult[] = [];
    for (const commit of commits) {
      const account = await tx.objectStore('accounts').get(commit.accountId);
      if (account?.householdId !== commit.householdId) {
        throw new Error('The account for this import isn’t in its household.');
      }
      const transactions = tx.objectStore('transactions');
      // The bank's category fills what rules don't, where AI won't decide (decision 0011).
      const aiOn = (await tx.objectStore('settings').get(commit.householdId))?.aiEnabled ?? false;
      const byHousehold = IDBKeyRange.only(commit.householdId);
      const categories = await tx
        .objectStore('categories')
        .index('householdId')
        .getAll(byHousehold);
      const subcategories = await tx
        .objectStore('subcategories')
        .index('householdId')
        .getAll(byHousehold);
      const tree: CategoryTree[] = categories.map((category) => ({
        category,
        subcategories: subcategories.filter((s) => s.categoryId === category.id),
      }));
      const answers = new Map(
        (
          await tx
            .objectStore('aiAnswers')
            .getAll(IDBKeyRange.bound([commit.householdId, ''], [commit.householdId, '\uffff']))
        ).map((a) => [a.merchantKey, a.subcategoryId]),
      );
      const byKey = transactions.index('accountId_dedupKey');
      const now = deps.clock.now().toISOString();
      const importId = deps.ids.newId();

      let added = 0;
      let alreadyStored = 0;
      for (const row of commit.rows) {
        if ((await byKey.count([commit.accountId, row.dedupKey])) > 0) {
          alreadyStored++;
          continue;
        }
        const rule = newestMatch(commit.rules, row);
        const merchant = renameFor(commit.rules, row) ?? row.merchant;
        const fromBank = rule
          ? null
          : bankFallback(
              { bankCategory: row.bankCategory, subcategoryId: null },
              {
                on: aiOn,
                askable: forAi(merchant) !== null,
                answer: answers.get(merchantKey(merchant)),
              },
              tree,
            );
        const transaction: Transaction = {
          id: deps.ids.newId(),
          householdId: commit.householdId,
          accountId: commit.accountId,
          importId,
          date: row.date,
          amount: row.amount,
          currency: commit.currency,
          description: row.description,
          merchant,
          bankCategory: row.bankCategory,
          subcategoryId: rule?.subcategoryId ?? fromBank,
          categorySource: rule ? 'rule' : fromBank !== null ? 'bank' : null,
          tagIds: tagsFor(commit.rules, row),
          note: null,
          dedupKey: row.dedupKey,
          createdAt: now,
        };
        await transactions.add(transaction);
        added++;
      }

      const importRecord: Import = {
        id: importId,
        householdId: commit.householdId,
        accountId: commit.accountId,
        source: commit.source,
        fileName: commit.fileName,
        importedAt: now,
        coversFrom: commit.coversFrom,
        coversTo: commit.coversTo,
        rowCount: commit.rowCount,
        addedCount: added,
        duplicateCount: commit.skippedCount + alreadyStored,
      };
      await tx.objectStore('imports').add(importRecord);
      results.push({ importRecord, added, alreadyStored });
    }
    await tx.done;
    return results;
  } catch (error) {
    abortQuietly(tx);
    throw error;
  }
}

/** The date range an import covers: the export's requested range if known, else its transactions'. */
export function importCoverage(
  firstDate: IsoDate | null,
  lastDate: IsoDate | null,
  hinted: { from: IsoDate | null; to: IsoDate | null },
): { coversFrom: IsoDate; coversTo: IsoDate } | null {
  const from = [firstDate, hinted.from].filter((d): d is IsoDate => d !== null).sort()[0];
  const to = [lastDate, hinted.to]
    .filter((d): d is IsoDate => d !== null)
    .sort()
    .at(-1);
  if (!from || !to || daysBetween(from, to) < 0) return null;
  return { coversFrom: from, coversTo: to };
}
