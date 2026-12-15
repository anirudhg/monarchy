import { merchantKey } from '../ai/categorize';
import type { Id, Transaction } from '../domain/model';
import { renameFor, rulesForNewNames } from '../domain/rules';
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

    const rulesStore = tx.objectStore('rules');
    const rules = await rulesStore.index('householdId').getAll(householdId);
    const store = tx.objectStore('transactions');
    const answers = tx.objectStore('aiAnswers');
    const recurring = tx.objectStore('recurringAnswers');
    const range = IDBKeyRange.bound([householdId, ''], [householdId, '￿']);
    const before = await store.index('householdId_date').getAll(range);
    // Old merchant key to new, for answers about whether it's recurring.
    const renamed = new Map<string, string>();
    const after: Transaction[] = [];
    for (const t of before) {
      // Cleaned up, then renamed if a rule says so.
      const cleaned = normalizeMerchant(t.description);
      const merchant = renameFor(rules, { ...t, merchant: cleaned }) ?? cleaned;
      after.push({ ...t, merchant });
      if (merchant === t.merchant) continue;
      await store.put({ ...t, merchant });
      const oldKey = merchantKey(t.merchant);
      const newKey = merchantKey(merchant);
      if (oldKey === newKey) continue;
      renamed.set(oldKey, newKey);
      if (await answers.get([householdId, newKey])) continue;
      const answer = await answers.get([householdId, oldKey]);
      if (answer) await answers.put({ ...answer, merchantKey: newKey });
    }

    // Whether it's recurring, for the merchant or one of its amounts ("<key>#<cents>").
    for (const said of await recurring.getAll(range)) {
      const [base = '', amount] = said.merchantKey.split('#');
      const to = renamed.get(base);
      if (to === undefined) continue;
      const moved = amount === undefined ? to : `${to}#${amount}`;
      if (!(await recurring.get([householdId, moved]))) {
        await recurring.put({ ...said, merchantKey: moved });
      }
    }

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
