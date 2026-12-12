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
import type { Id, Transaction } from '../domain/model';
import { abortQuietly } from './abort';
import { defaultDeps, listCategoryTree, type Clock } from './households';
import type { AiAnswer, MonarchyDb } from './schema';
import { readApiKey, SettingsError } from './settings';
import { listTransactions } from './transactions';
import { addUsage } from './usage';

export interface AiDeps {
  clock: Clock;
  send: (apiKey: string, body: string, onText: (textSoFar: string) => void) => Promise<unknown>;
}

const defaultAiDeps: AiDeps = {
  clock: defaultDeps.clock,
  send: (apiKey, body, onText) => sendCategorizeRequest(apiKey, body, onText),
};

/** Merchants answered so far, of those being asked about. */
export interface AiProgress {
  done: number;
  total: number;
}

export interface AiResult {
  /** Transactions AI put in a sub-category. */
  categorized: number;
  /** Transactions left uncategorized because AI was unsure. */
  unsure: number;
}

export async function countUncategorized(db: MonarchyDb, householdId: Id): Promise<number> {
  return (await listTransactions(db, householdId)).filter((t) => t.subcategoryId === null).length;
}

/** Uncategorized transactions whose merchant AI hasn't been asked about yet. */
export async function countAskable(db: MonarchyDb, householdId: Id): Promise<number> {
  const [transactions, answers] = await Promise.all([
    listTransactions(db, householdId),
    db.getAll('aiAnswers', IDBKeyRange.bound([householdId, ''], [householdId, '\uffff'])),
  ]);
  const answered = new Set(answers.map((a) => a.merchantKey));
  return transactions.filter(
    (t) => t.subcategoryId === null && !answered.has(merchantKey(t.merchant)),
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
  const apiKey = await readApiKey(db, householdId);
  if (apiKey === null) throw new SettingsError('Add an API key first.');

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
    if (t.subcategoryId !== null) continue;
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
      const request = buildCategorizeRequest({ merchants, examples, options });
      const reply = await deps.send(apiKey, request.body, (text) => {
        onProgress({ done: Math.min(start + countAnswers(text), total), total });
      });
      const answers = readAnswers(reply, request.codes, merchants.length);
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
  await addUsage(db, householdId, {
    'ai.categorized': result.categorized,
    'ai.unsure': result.unsure,
  });
  return result;
}

/** The sub-categories AI may answer with: every one not archived. */
function pickOptions(tree: Awaited<ReturnType<typeof listCategoryTree>>): SubcategoryOption[] {
  return tree
    .filter(({ category }) => !category.archived)
    .flatMap(({ category, subcategories }) =>
      subcategories
        .filter((s) => !s.archived)
        .map((s) => ({ id: s.id, key: s.key, name: s.name, categoryName: category.name })),
    );
}

/** Merchants checked at most, newest filed first. Up to 2 requests. */
export const ACCURACY_SAMPLE = 200;

export interface AccuracyResult {
  /** Merchants checked. */
  total: number;
  /** AI picked what you did. */
  agreed: number;
  /** AI said unsure, or gave no usable answer. */
  unsure: number;
  /** AI picked something else. */
  misses: { merchant: string; yours: Id; ai: Id }[];
}

interface Sample {
  key: string;
  merchant: string;
  bankCategory: string | null;
  yours: Id;
}

/**
 * Merchants you or your rules filed, newest first, each with your answer: the
 * sub-category you used most for it (ties: the newest). Archived answers are skipped.
 */
function accuracySample(transactions: readonly Transaction[], usable: ReadonlySet<Id>): Sample[] {
  const filed = transactions
    .filter(
      (t) =>
        t.subcategoryId !== null &&
        usable.has(t.subcategoryId) &&
        (t.categorySource === 'user' || t.categorySource === 'rule'),
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.date.localeCompare(a.date));
  const byMerchant = new Map<string, { first: Transaction; counts: Map<Id, number> }>();
  for (const t of filed) {
    if (t.subcategoryId === null) continue;
    const key = merchantKey(t.merchant);
    const entry = byMerchant.get(key) ?? { first: t, counts: new Map<Id, number>() };
    entry.counts.set(t.subcategoryId, (entry.counts.get(t.subcategoryId) ?? 0) + 1);
    byMerchant.set(key, entry);
  }
  return [...byMerchant].slice(0, ACCURACY_SAMPLE).map(([key, { first, counts }]) => {
    // Map order is newest first, so the first of the most used wins a tie.
    const [yours] = [...counts].reduce((best, next) => (next[1] > best[1] ? next : best));
    return { key, merchant: first.merchant, bankCategory: first.bankCategory, yours };
  });
}

/** How many merchants an accuracy check would ask about. */
export async function countCheckable(db: MonarchyDb, householdId: Id): Promise<number> {
  const [transactions, tree] = await Promise.all([
    listTransactions(db, householdId),
    listCategoryTree(db, householdId),
  ]);
  return accuracySample(transactions, new Set(pickOptions(tree).map((o) => o.id))).length;
}

/**
 * Asks AI about merchants you already filed and compares its picks with yours (decision
 * 0014). Each request's examples come only from other merchants, so AI can't copy your
 * answer. Saves nothing and changes nothing.
 */
export async function checkAccuracy(
  db: MonarchyDb,
  householdId: Id,
  onProgress: (progress: AiProgress) => void = () => undefined,
  deps: AiDeps = defaultAiDeps,
): Promise<AccuracyResult> {
  const apiKey = await readApiKey(db, householdId);
  if (apiKey === null) throw new SettingsError('Add an API key first.');
  const [transactions, tree] = await Promise.all([
    listTransactions(db, householdId),
    listCategoryTree(db, householdId),
  ]);
  const options = pickOptions(tree);
  const sample = accuracySample(transactions, new Set(options.map((o) => o.id)));
  const allExamples = pastPicks(transactions);
  const result: AccuracyResult = { total: sample.length, agreed: 0, unsure: 0, misses: [] };
  const total = sample.length;
  onProgress({ done: 0, total });

  for (let start = 0; start < total; start += MAX_MERCHANTS_PER_REQUEST) {
    const batch = sample.slice(start, start + MAX_MERCHANTS_PER_REQUEST);
    const asked = new Set(batch.map((s) => s.key));
    const examples = allExamples.filter((p) => !asked.has(merchantKey(p.merchant)));
    const request = buildCategorizeRequest({
      merchants: batch.map(({ merchant, bankCategory }) => ({ merchant, bankCategory })),
      examples,
      options,
    });
    const reply = await deps.send(apiKey, request.body, (text) => {
      onProgress({ done: Math.min(start + countAnswers(text), total), total });
    });
    const answers = readAnswers(reply, request.codes, batch.length);
    batch.forEach((s, i) => {
      const ai = answers.get(i) ?? null;
      if (ai === null) result.unsure++;
      else if (ai === s.yours) result.agreed++;
      else result.misses.push({ merchant: s.merchant, yours: s.yours, ai });
    });
    onProgress({ done: Math.min(start + batch.length, total), total });
  }
  return result;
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

/** Puts each uncategorized transaction where AI answered for its merchant. */
async function applyAnswers(db: MonarchyDb, householdId: Id): Promise<AiResult> {
  const tx = db.transaction(['transactions', 'aiAnswers', 'subcategories'], 'readwrite');
  try {
    const [transactions, answers, subcategories] = await Promise.all([
      tx
        .objectStore('transactions')
        .index('householdId_date')
        .getAll(IDBKeyRange.bound([householdId, ''], [householdId, '￿'])),
      tx.objectStore('aiAnswers').getAll(IDBKeyRange.bound([householdId, ''], [householdId, '￿'])),
      tx.objectStore('subcategories').index('householdId').getAll(householdId),
    ]);
    const usable = new Set(subcategories.filter((s) => !s.archived).map((s) => s.id));
    const byMerchant = new Map(answers.map((a) => [a.merchantKey, a.subcategoryId]));
    const result: AiResult = { categorized: 0, unsure: 0 };
    const writes: Promise<unknown>[] = [];
    for (const t of transactions) {
      if (t.subcategoryId !== null) continue;
      const answer = byMerchant.get(merchantKey(t.merchant));
      if (answer === undefined) continue;
      if (answer === null || !usable.has(answer)) {
        result.unsure++;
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
