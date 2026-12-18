import { forAi } from '../ai/redact';
import { bankFallback } from '../domain/bankCategories';
import { merchantKey } from '../domain/merchantKey';
import type { UpgradeTx } from './schema';

/**
 * v15: once, gives each uncategorized transaction the bank's category where AI won't decide: AI
 * is off, it was unsure, or the name can't be sent to it (decision 0011).
 */
export async function fillFromBank(tx: UpgradeTx): Promise<void> {
  const [households, settings, categories, subcategories, answers] = await Promise.all([
    tx.objectStore('households').getAll(),
    tx.objectStore('settings').getAll(),
    tx.objectStore('categories').getAll(),
    tx.objectStore('subcategories').getAll(),
    tx.objectStore('aiAnswers').getAll(),
  ]);
  const transactions = tx.objectStore('transactions');
  for (const household of households) {
    const aiOn = settings.find((s) => s.householdId === household.id)?.aiEnabled ?? false;
    const tree = categories
      .filter((c) => c.householdId === household.id)
      .map((category) => ({
        category,
        subcategories: subcategories.filter((s) => s.categoryId === category.id),
      }));
    const byMerchant = new Map(
      answers
        .filter((a) => a.householdId === household.id)
        .map((a) => [a.merchantKey, a.subcategoryId]),
    );
    const stored = await transactions
      .index('householdId_date')
      .getAll(IDBKeyRange.bound([household.id, ''], [household.id, '\uffff']));
    for (const t of stored) {
      if (t.subcategoryId !== null || t.categorySource !== null) continue;
      const subcategoryId = bankFallback(
        t,
        {
          on: aiOn,
          askable: forAi(t.merchant) !== null,
          answer: byMerchant.get(merchantKey(t.merchant)),
        },
        tree,
      );
      if (subcategoryId !== null) {
        await transactions.put({ ...t, subcategoryId, categorySource: 'bank' });
      }
    }
  }
}
