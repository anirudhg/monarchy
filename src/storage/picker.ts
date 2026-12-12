import { merchantKey } from '../ai/categorize';
import { addToAiLog, monthKey } from '../domain/aiLog';
import type { CategoryTree } from '../domain/categories';
import type { Id, Settings, Transaction } from '../domain/model';
import { addRecentPick, guessSubcategories, type PickerOption } from '../domain/picker';
import { abortQuietly } from './abort';
import { setTransactionCategory } from './categories';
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
