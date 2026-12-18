import { merchantKey } from '../ai/categorize';
import { addToAiLog, monthKey } from '../domain/aiLog';
import type { CategoryTree } from '../domain/categories';
import type { Id, Settings, Transaction } from '../domain/model';
import { addRecentPick, guessSubcategories, type PickerOption } from '../domain/picker';
import { abortQuietly } from './abort';
import { CategoryChangeError, setTransactionCategory } from './categories';
import type { MonarchyDb } from './schema';
import { listTransactions } from './transactions';

/**
 * Guesses for a transaction's category: how you or your rules filed the same merchant,
 * AI's saved answer for it, then your recent picks (domain/picker.ts).
 */
export async function loadGuesses(
  db: MonarchyDb,
  householdId: Id,
  transaction: Transaction,
  tree: readonly CategoryTree[],
): Promise<PickerOption[]> {
  const key = merchantKey(transaction.merchant);
  const [transactions, answer, settings] = await Promise.all([
    listTransactions(db, householdId),
    db.get('aiAnswers', [householdId, key]),
    db.get('settings', householdId),
  ]);
  const merchantFilings = transactions
    .filter(
      (t) =>
        t.id !== transaction.id &&
        t.subcategoryId !== null &&
        (t.categorySource === 'user' || t.categorySource === 'rule') &&
        merchantKey(t.merchant) === key,
    )
    .flatMap((t) => (t.subcategoryId === null ? [] : [t.subcategoryId]));
  return guessSubcategories(tree, {
    current: transaction.subcategoryId,
    merchantFilings,
    aiAnswer: answer?.subcategoryId ?? null,
    recent: settings?.recentPicks ?? [],
  });
}

/**
 * Files a transaction by hand (null: uncategorized) and remembers the pick for guesses.
 * Moving one of AI's picks elsewhere counts in this month's AI log.
 */
export async function pickCategory(
  db: MonarchyDb,
  householdId: Id,
  transactionId: Id,
  subcategoryId: Id | null,
  now: () => Date = () => new Date(),
): Promise<void> {
  const before = await db.get('transactions', transactionId);
  await setTransactionCategory(db, householdId, transactionId, subcategoryId);
  const changedAi = before?.categorySource === 'llm' && before.subcategoryId !== subcategoryId;
  if (subcategoryId === null && !changedAi) return;
  const tx = db.transaction('settings', 'readwrite');
  try {
    let next: Settings = (await tx.store.get(householdId)) ?? {
      householdId,
      aiEnabled: false,
      apiKey: null,
    };
    if (subcategoryId !== null) {
      next = { ...next, recentPicks: addRecentPick(next.recentPicks ?? [], subcategoryId) };
    }
    if (changedAi) {
      next = { ...next, aiLog: addToAiLog(next.aiLog ?? {}, monthKey(now()), { changed: 1 }) };
    }
    await tx.store.put(next);
    await tx.done;
  } catch (error) {
    abortQuietly(tx);
    throw error;
  }
}

/** A change to several transactions that can't be made. The message is safe to show. */
const SOME_GONE = 'Some of these transactions no longer exist. Nothing was changed.';

/**
 * Files several transactions by hand under one sub-category (null: uncategorized), all or
 * none, as one pick for guesses. Moving AI's picks elsewhere counts in this month's AI log, as one at a time does.
 */
export async function pickCategoryForAll(
  db: MonarchyDb,
  householdId: Id,
  transactionIds: readonly Id[],
  subcategoryId: Id | null,
  now: () => Date = () => new Date(),
): Promise<void> {
  const tx = db.transaction(['subcategories', 'transactions', 'settings'], 'readwrite');
  try {
    if (subcategoryId !== null) {
      const subcategory = await tx.objectStore('subcategories').get(subcategoryId);
      if (subcategory?.householdId !== householdId) {
        throw new CategoryChangeError('That sub-category no longer exists.');
      }
    }
    const store = tx.objectStore('transactions');
    let changedAi = 0;
    for (const id of new Set(transactionIds)) {
      const transaction = await store.get(id);
      if (transaction?.householdId !== householdId) throw new CategoryChangeError(SOME_GONE);
      if (transaction.categorySource === 'llm' && transaction.subcategoryId !== subcategoryId) {
        changedAi += 1;
      }
      await store.put({
        ...transaction,
        subcategoryId,
        categorySource: subcategoryId === null ? null : 'user',
      });
    }
    const settings = tx.objectStore('settings');
    const before: Settings = (await settings.get(householdId)) ?? {
      householdId,
      aiEnabled: false,
      apiKey: null,
    };
    await settings.put({
      ...before,
      ...(subcategoryId !== null && {
        recentPicks: addRecentPick(before.recentPicks ?? [], subcategoryId),
      }),
      ...(changedAi > 0 && {
        aiLog: addToAiLog(before.aiLog ?? {}, monthKey(now()), { changed: changedAi }),
      }),
    });
    await tx.done;
  } catch (error) {
    abortQuietly(tx);
    throw error;
  }
}
