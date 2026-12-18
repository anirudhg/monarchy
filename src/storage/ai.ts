import {
  buildCategorizeRequest,
  countAnswers,
  MAX_MERCHANTS_PER_REQUEST,
  merchantKey,
  readAnswers,
  sendCategorizeRequest,
  type MerchantToCategorize,
  type PastPick,
  type SubcategoryOption,
} from '../ai/categorize';
import { forAi } from '../ai/redact';
import { monthKey } from '../domain/aiLog';
import { bankFallback } from '../domain/bankCategories';
import type { CategoryTree } from '../domain/categories';
import type { Id, Transaction } from '../domain/model';
import { abortQuietly } from './abort';
import { defaultDeps, listCategoryTree, type Clock } from './households';
import type { AiAnswer, MonarchyDb } from './schema';
import type { AiProvider } from '../domain/settings';
import { logAi, readAiKey, SettingsError } from './settings';
import { listTransactions } from './transactions';

export interface AiDeps {
  clock: Clock;
  send: (
    apiKey: string,
    body: string,
    onText: (textSoFar: string) => void,
    provider: AiProvider,
  ) => Promise<unknown>;
}

const defaultAiDeps: AiDeps = {
  clock: defaultDeps.clock,
  send: (apiKey, body, onText, provider) =>
    sendCategorizeRequest(apiKey, body, onText, undefined, provider),
};

/** Merchants answered so far, of those being asked about. */
export interface AiProgress {
  done: number;
  total: number;
}

export interface AiResult {
  /** Transactions AI put in a sub-category. */
  categorized: number;
  /** Transactions AI won't categorize that got the bank's category instead (decision 0011). */
  fromBank: number;
  /** Transactions left uncategorized because AI was unsure. */
  unsure: number;
}

export async function countUncategorized(db: MonarchyDb, householdId: Id): Promise<number> {
  return (await listTransactions(db, householdId)).filter((t) => t.subcategoryId === null).length;
}

/**
 * Uncategorized transactions whose merchant AI hasn't been asked about yet. Payments between
 * people and transfers are never asked about (decision 0027), so they don't count.
 */
export async function countAskable(db: MonarchyDb, householdId: Id): Promise<number> {
  const [transactions, answers] = await Promise.all([
    listTransactions(db, householdId),
    db.getAll('aiAnswers', IDBKeyRange.bound([householdId, ''], [householdId, '\uffff'])),
  ]);
  const answered = new Set(answers.map((a) => a.merchantKey));
  return transactions.filter(
    (t) =>
      t.subcategoryId === null &&
      !answered.has(merchantKey(t.merchant)) &&
      forAi(t.merchant) !== null,
  ).length;
}

/** Your own picks and your rules', newest first: AI's own picks never teach it. */
function pastPicks(transactions: readonly Transaction[]): PastPick[] {
  const seen = new Set<string>();
  const picks: PastPick[] = [];
  const filed = transactions
    .filter(
      (t) =>
        t.subcategoryId !== null && (t.categorySource === 'user' || t.categorySource === 'rule'),
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.date.localeCompare(a.date));
  for (const t of filed) {
    const key = merchantKey(t.merchant);
    if (t.subcategoryId === null || seen.has(key)) continue;
    seen.add(key);
    picks.push({ merchant: t.merchant, subcategoryId: t.subcategoryId });
  }
  return picks;
}

/**
 * Categorize every uncategorized transaction with AI. Each merchant is asked about
 * once: answers (including "unsure") are saved, and later transactions reuse them.
 * Never touches a transaction you or a rule categorized.
 */
export async function categorizeWithAi(
  db: MonarchyDb,
  householdId: Id,
  onProgress: (progress: AiProgress) => void = () => undefined,
  deps: AiDeps = defaultAiDeps,
): Promise<AiResult> {
  const key = await readAiKey(db, householdId);
  if (key === null) throw new SettingsError('Add an API key first.');
  const { apiKey, provider } = key;

  const [transactions, tree, saved] = await Promise.all([
    listTransactions(db, householdId),
    listCategoryTree(db, householdId),
    db.getAll('aiAnswers', IDBKeyRange.bound([householdId, ''], [householdId, '￿'])),
  ]);
  const answered = new Set(saved.map((a) => a.merchantKey));

  // Each merchant not asked about yet, once, with the first bank category seen for it.
  const toAsk = new Map<string, MerchantToCategorize>();
  const oldestFirst = [...transactions].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  for (const t of oldestFirst) {
    if (t.subcategoryId !== null || forAi(t.merchant) === null) continue;
    const key = merchantKey(t.merchant);
    if (!answered.has(key) && !toAsk.has(key)) {
      toAsk.set(key, { merchant: t.merchant, bankCategory: t.bankCategory });
    }
  }

  if (toAsk.size > 0) {
    const options = pickOptions(tree);
    const examples = pastPicks(transactions);
    const keys = [...toAsk.keys()];
    const total = keys.length;
    onProgress({ done: 0, total });
    for (let start = 0; start < keys.length; start += MAX_MERCHANTS_PER_REQUEST) {
      const batch = keys.slice(start, start + MAX_MERCHANTS_PER_REQUEST);
      const merchants = batch.map((key) => toAsk.get(key)).filter((m) => m !== undefined);
      const request = buildCategorizeRequest({ merchants, examples, options }, provider);
      const reply = await deps.send(
        apiKey,
        request.body,
        (text) => {
          onProgress({ done: Math.min(start + countAnswers(text), total), total });
        },
        provider,
      );
      const answers = readAnswers(reply, request.codes, request.asked, provider);
      const answeredAt = deps.clock.now().toISOString();
      await saveAnswers(
        db,
        [...answers].flatMap(([i, subcategoryId]) => {
          const key = batch[i];
          return key === undefined
            ? []
            : [{ householdId, merchantKey: key, subcategoryId, answeredAt }];
        }),
      );
      // Complete even if some merchants got no answer (they're asked again next time).
      onProgress({ done: Math.min(start + batch.length, total), total });
    }
  }
  const result = await applyAnswers(db, householdId);
  if (result.categorized > 0) {
    await logAi(db, householdId, monthKey(deps.clock.now()), { categorized: result.categorized });
  }
  return result;
}

/** The sub-categories AI may answer with: every one not archived. */
function pickOptions(tree: Awaited<ReturnType<typeof listCategoryTree>>): SubcategoryOption[] {
  return tree
    .filter(({ category }) => !category.archived)
    .flatMap(({ category, subcategories }) =>
      subcategories
        .filter((s) => !s.archived)
        .map((s) => ({
          id: s.id,
          key: s.key,
          name: s.name,
          categoryName: category.name,
          kind: category.kind,
        })),
    );
}

async function saveAnswers(db: MonarchyDb, answers: AiAnswer[]): Promise<void> {
  const tx = db.transaction('aiAnswers', 'readwrite');
  try {
    await Promise.all(answers.map((a) => tx.store.put(a)));
    await tx.done;
  } catch (error) {
    abortQuietly(tx);
    throw error;
  }
}

/**
 * Puts each uncategorized transaction where AI answered for its merchant. Where AI was unsure, or
 * can't be asked, the bank's category fills in when it's a clear match (decision 0011).
 */
async function applyAnswers(db: MonarchyDb, householdId: Id): Promise<AiResult> {
  const tx = db.transaction(
    ['transactions', 'aiAnswers', 'categories', 'subcategories'],
    'readwrite',
  );
  try {
    const [transactions, answers, categories, subcategories] = await Promise.all([
      tx
        .objectStore('transactions')
        .index('householdId_date')
        .getAll(IDBKeyRange.bound([householdId, ''], [householdId, '￿'])),
      tx.objectStore('aiAnswers').getAll(IDBKeyRange.bound([householdId, ''], [householdId, '￿'])),
      tx.objectStore('categories').index('householdId').getAll(householdId),
      tx.objectStore('subcategories').index('householdId').getAll(householdId),
    ]);
    const tree: CategoryTree[] = categories.map((category) => ({
      category,
      subcategories: subcategories.filter((s) => s.categoryId === category.id),
    }));
    const usable = new Set(subcategories.filter((s) => !s.archived).map((s) => s.id));
    const byMerchant = new Map(answers.map((a) => [a.merchantKey, a.subcategoryId]));
    const result: AiResult = { categorized: 0, fromBank: 0, unsure: 0 };
    const writes: Promise<unknown>[] = [];
    for (const t of transactions) {
      if (t.subcategoryId !== null) continue;
      const answered = byMerchant.get(merchantKey(t.merchant));
      // An answer that's since been archived counts as unsure.
      const answer =
        answered === undefined || answered === null || usable.has(answered) ? answered : null;
      if (answer === undefined && forAi(t.merchant) !== null) continue;
      if (answer === undefined || answer === null) {
        const fromBank = bankFallback(
          t,
          { on: true, askable: forAi(t.merchant) !== null, answer },
          tree,
        );
        if (fromBank === null) {
          if (answer === null) result.unsure++;
          continue;
        }
        result.fromBank++;
        writes.push(
          tx
            .objectStore('transactions')
            .put({ ...t, subcategoryId: fromBank, categorySource: 'bank' }),
        );
        continue;
      }
      result.categorized++;
      writes.push(
        tx.objectStore('transactions').put({ ...t, subcategoryId: answer, categorySource: 'llm' }),
      );
    }
    await Promise.all(writes);
    await tx.done;
    return result;
  } catch (error) {
    abortQuietly(tx);
    throw error;
  }
}
