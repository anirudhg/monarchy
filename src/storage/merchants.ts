import { merchantKey } from '../ai/categorize';
import type { Id, Transaction } from '../domain/model';
import { rulesForNewNames } from '../domain/rules';
import { MERCHANT_CLEANUP_VERSION, normalizeMerchant } from '../import/merchant';
import { abortQuietly } from './abort';
import type { MonarchyDb } from './schema';
import { defaultSettings } from './settings';

/**
 * Clean up merchant names stored by an older version of the cleanup, once per
 * MERCHANT_CLEANUP_VERSION (decision 0015). Rules that now match fewer transactions
 * are updated to the new name when that's safe, else kept for Settings to list.
 * AI's answer for a merchant, and whether it's recurring, move to its new name, so neither is
 * asked again.
 */
export async function cleanUpMerchants(db: MonarchyDb, householdId: Id): Promise<void> {
  const tx = db.transaction(
    ['transactions', 'aiAnswers', 'recurringAnswers', 'rules', 'settings'],
    'readwrite',
  );
  try {
    const settingsStore = tx.objectStore('settings');
    const settings = (await settingsStore.get(householdId)) ?? defaultSettings(householdId);
    if ((settings.merchantCleanup ?? 0) >= MERCHANT_CLEANUP_VERSION) {
      await tx.done;
      return;
    }

    const store = tx.objectStore('transactions');
    const answers = tx.objectStore('aiAnswers');
    const recurring = tx.objectStore('recurringAnswers');
    const range = IDBKeyRange.bound([householdId, ''], [householdId, '￿']);
    const before = await store.index('householdId_date').getAll(range);
    const after: Transaction[] = [];
    for (const t of before) {
      const merchant = normalizeMerchant(t.description);
      after.push({ ...t, merchant });
      if (merchant === t.merchant) continue;
      await store.put({ ...t, merchant });
      const oldKey = merchantKey(t.merchant);
      const newKey = merchantKey(merchant);
      if (oldKey === newKey) continue;
      if (!(await recurring.get([householdId, newKey]))) {
        const said = await recurring.get([householdId, oldKey]);
        if (said) await recurring.put({ ...said, merchantKey: newKey });
      }
      if (await answers.get([householdId, newKey])) continue;
      const answer = await answers.get([householdId, oldKey]);
      if (answer) await answers.put({ ...answer, merchantKey: newKey });
    }

    const rulesStore = tx.objectStore('rules');
    const rules = await rulesStore.index('householdId').getAll(householdId);
    const { updated, check } = rulesForNewNames(rules, before, after);
    for (const rule of updated) await rulesStore.put(rule);

    const earlier = settings.cleanupRules ?? { updated: [], check: [] };
    const join = (a: readonly Id[], b: readonly { id: Id }[]) => [
      ...new Set([...a, ...b.map((r) => r.id)]),
    ];
    await settingsStore.put({
      ...settings,
      merchantCleanup: MERCHANT_CLEANUP_VERSION,
      ...((updated.length > 0 || check.length > 0) && {
        cleanupRules: {
          updated: join(earlier.updated, updated),
          check: join(earlier.check, check),
        },
      }),
    });
    await tx.done;
  } catch (error) {
    abortQuietly(tx);
    throw error;
  }
}
